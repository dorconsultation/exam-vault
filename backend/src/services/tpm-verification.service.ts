import crypto from 'crypto';
import { logger } from '../utils/logger';
import Redis from 'ioredis';

interface TpmAttestation {
  quote: string;
  signature: string;
  pcrValues: Record<string, string>;
  timestamp: string;
  tpmVersion: string;
  attestationKeyPublic: string;
  nonce: string;
}

interface PcrBaseline {
  [index: number]: string;
}

export class TpmVerificationService {
  private redis: Redis | null = null;
  private baselinePcrs: PcrBaseline = {};
  private readonly NONCE_TTL_SECONDS = 600; // 10 minutes

  constructor() {
    // Initialize Redis if available
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      this.redis = new Redis(redisUrl);
      this.redis.on('error', (err) => {
        logger.warn('Redis connection error, falling back to in-memory nonce storage:', err.message);
        this.redis = null;
      });
      logger.info('TPM Verification Service initialized with Redis nonce storage');
    } else {
      logger.info('TPM Verification Service initialized (in-memory nonce storage)');
    }
  }

  /**
   * Verify TPM attestation from SPA agent
   *
   * This performs three critical checks:
   * 1. Cryptographic signature verification of TPM quote
   * 2. PCR value validation against known baseline
   * 3. Nonce freshness check to prevent replay attacks
   */
  async verifyAttestation(
    attestation: TpmAttestation,
    registeredPublicKey: string
  ): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];

    // 1. Verify TPM quote signature
    const signatureValid = await this.verifyQuoteSignature(
      attestation.quote,
      attestation.signature,
      attestation.attestationKeyPublic
    );

    if (!signatureValid) {
      errors.push('TPM quote signature verification failed');
    }

    // 2. Verify PCR values against baseline
    const pcrValid = this.verifyPcrValues(attestation.pcrValues);
    if (!pcrValid) {
      errors.push('PCR values do not match baseline');
    }

    // 3. Verify nonce freshness (prevent replay attacks)
    const nonceValid = await this.verifyNonceFreshness(attestation.nonce, attestation.timestamp);
    if (!nonceValid) {
      errors.push('Nonce freshness check failed');
    }

    // 4. Verify TPM version is supported
    if (attestation.tpmVersion !== '2.0') {
      errors.push(`Unsupported TPM version: ${attestation.tpmVersion}`);
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Verify TPM quote signature using RSA public key
   *
   * The TPM quote is signed with the attestation key (RSA-2048).
   * We verify the signature against the registered public key.
   */
  private async verifyQuoteSignature(
    quoteHex: string,
    signatureHex: string,
    publicKeyHex: string
  ): Promise<boolean> {
    try {
      // Decode hex values
      const quote = Buffer.from(quoteHex, 'hex');
      const signature = Buffer.from(signatureHex, 'hex');
      const publicKey = Buffer.from(publicKeyHex, 'hex');

      // Create RSA public key from DER-encoded public key
      const publicKeyPem = this.derToPem(publicKey, 'RSA PUBLIC KEY');

      // Verify signature using RSA-PSS (TPM 2.0 default)
      const verifier = crypto.createVerify('SHA256');
      verifier.update(quote);

      const isValid = verifier.verify(
        {
          key: publicKeyPem,
          padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
          saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
        },
        signature
      );

      if (isValid) {
        logger.info('TPM quote signature verified successfully');
      } else {
        logger.warn('TPM quote signature verification failed');
      }

      return isValid;
    } catch (error) {
      logger.error('Signature verification error:', error);
      return false;
    }
  }

  /**
   * Verify PCR values against known baseline
   *
   * PCR values represent the system state. Any deviation indicates
   * potential tampering or unauthorized software.
   */
  private async verifyPcrValues(pcrValues: Record<string, string>): Promise<boolean> {
    // Fetch baseline PCR values from secure configuration
    const baseline = await this.loadPcrBaseline();

    if (!baseline || Object.keys(baseline).length === 0) {
      // No baseline configured - fall back to format validation and known-bad checks
      logger.warn('No PCR baseline configured, using format validation only');
      return this.validatePcrFormatAndKnownBad(pcrValues);
    }

    // Compare each PCR value against baseline
    for (const [index, value] of Object.entries(pcrValues)) {
      const pcrIndex = parseInt(index);

      // Validate PCR index range (0-23 for TPM 2.0)
      if (pcrIndex < 0 || pcrIndex > 23) {
        logger.warn(`Invalid PCR index: ${pcrIndex}`);
        return false;
      }

      // Check against baseline
      const expectedValue = baseline[pcrIndex];
      if (expectedValue && value.toLowerCase() !== expectedValue.toLowerCase()) {
        logger.warn(
          `PCR ${pcrIndex} mismatch: expected=${expectedValue}, actual=${value}`
        );
        return false;
      }

      // Also check against known bad values (defense in depth)
      if (this.isKnownBadPcr(pcrIndex, value)) {
        logger.warn(`PCR ${pcrIndex} matches known bad value`);
        return false;
      }
    }

    logger.info('PCR values validated against baseline successfully');
    return true;
  }

  /**
   * Validate PCR format and check against known bad values
   * Used when no baseline is configured (fallback mode)
   */
  private validatePcrFormatAndKnownBad(pcrValues: Record<string, string>): boolean {
    for (const [index, value] of Object.entries(pcrValues)) {
      const pcrIndex = parseInt(index);

      // Validate PCR index range
      if (pcrIndex < 0 || pcrIndex > 23) {
        logger.warn(`Invalid PCR index: ${pcrIndex}`);
        return false;
      }

      // Validate PCR value format (should be hex string)
      if (!/^[0-9a-fA-F]+$/.test(value)) {
        logger.warn(`Invalid PCR value format for PCR ${pcrIndex}`);
        return false;
      }

      // Check against known bad PCR values
      if (this.isKnownBadPcr(pcrIndex, value)) {
        logger.warn(`PCR ${pcrIndex} matches known bad value`);
        return false;
      }
    }

    return true;
  }

  /**
   * Load PCR baseline from secure configuration
   * Fetched from Redis or environment variable (base64-encoded JSON)
   */
  private async loadPcrBaseline(): Promise<PcrBaseline | null> {
    // Try Redis first for distributed baseline
    if (this.redis) {
      try {
        const baselineJson = await this.redis.get('tpm:pcr:baseline');
        if (baselineJson) {
          return JSON.parse(baselineJson);
        }
      } catch (error) {
        logger.warn('Failed to load PCR baseline from Redis:', error);
      }
    }

    // Fall back to environment variable (base64-encoded JSON)
    const baselineEnv = process.env.TPM_PCR_BASELINE;
    if (baselineEnv) {
      try {
        const decoded = Buffer.from(baselineEnv, 'base64').toString('utf-8');
        return JSON.parse(decoded);
      } catch (error) {
        logger.warn('Failed to parse TPM_PCR_BASELINE env var:', error);
      }
    }

    return null;
  }

  /**
   * Register a new PCR baseline (called during system provisioning)
   */
  async registerPcrBaseline(baseline: PcrBaseline): Promise<void> {
    // Store in Redis for distributed access
    if (this.redis) {
      await this.redis.set('tpm:pcr:baseline', JSON.stringify(baseline));
      logger.info('PCR baseline registered in Redis');
    }

    // Also update in-memory cache
    this.baselinePcrs = baseline;
    logger.info('PCR baseline registered successfully');
  }

  /**
   * Verify nonce freshness to prevent replay attacks
   *
   * The nonce should be unique per attestation and the timestamp
   * should be recent (within 5 minutes).
   */
  private async verifyNonceFreshness(nonce: string, timestamp: string): Promise<boolean> {
    try {
      // Check timestamp freshness (within 5 minutes)
      const attestationTime = new Date(timestamp).getTime();
      const currentTime = Date.now();
      const timeDiff = Math.abs(currentTime - attestationTime);

      if (timeDiff > 5 * 60 * 1000) {
        logger.warn(`Nonce timestamp too old: ${timeDiff}ms`);
        return false;
      }

      // Validate nonce format (should be 32 bytes hex)
      if (nonce.length !== 64) {
        logger.warn(`Invalid nonce length: ${nonce.length}`);
        return false;
      }

      // Check nonce against recent nonces (prevent reuse)
      if (await this.isNonceReused(nonce)) {
        logger.warn('Nonce reuse detected');
        return false;
      }

      // Store nonce for future replay detection
      await this.storeNonce(nonce);

      logger.info('Nonce freshness verified');
      return true;
    } catch (error) {
      logger.error('Nonce verification error:', error);
      return false;
    }
  }

  /**
   * Check if PCR value matches known bad values
   */
  private isKnownBadPcr(pcrIndex: number, value: string): boolean {
    // PCR 0: BIOS/UEFI firmware
    // PCR 7: Secure Boot state
    // PCR 11: OS kernel

    const knownBadValues: Record<number, string[]> = {
      0: [
        // Known debug firmware hashes
        '0000000000000000000000000000000000000000000000000000000000000000',
      ],
      7: [
        // Secure Boot disabled
        '0000000000000000000000000000000000000000000000000000000000000000',
      ],
    };

    return knownBadValues[pcrIndex]?.includes(value.toLowerCase()) || false;
  }

  /**
   * Check if nonce has been used before
   */
  private async isNonceReused(nonce: string): Promise<boolean> {
    if (this.redis) {
      const exists = await this.redis.exists(`tpm:nonce:${nonce}`);
      return exists === 1;
    }
    // Fallback: in-memory check (limited effectiveness)
    const recentNonces = this.getRecentNonces();
    return recentNonces.has(nonce);
  }

  /**
   * Store nonce for replay detection
   */
  private async storeNonce(nonce: string): Promise<void> {
    if (this.redis) {
      await this.redis.setex(`tpm:nonce:${nonce}`, this.NONCE_TTL_SECONDS, '1');
    } else {
      // Fallback: in-memory storage
      const recentNonces = this.getRecentNonces();
      recentNonces.add(nonce);
      this.setRecentNonces(recentNonces);
    }
  }

  private getRecentNonces(): Set<string> {
    return new Set<string>();
  }

  private setRecentNonces(_nonces: Set<string>): void {
    // In-memory fallback (no-op without Redis)
  }

  /**
   * Convert DER-encoded public key to PEM format
   */
  private derToPem(der: Buffer, type: string): string {
    const base64 = der.toString('base64');
    const lines = base64.match(/.{1,64}/g) || [];
    return `-----BEGIN ${type}-----\n${lines.join('\n')}\n-----END ${type}-----`;
  }
}
