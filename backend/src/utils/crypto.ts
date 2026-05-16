import crypto from 'crypto';
import { logger } from './logger';

// AES-256-GCM encryption
export function encryptPDF(buffer: Buffer): {
  encrypted: Buffer;
  iv: string;
  authTag: string;
  sessionKey: string;
} {
  const sessionKey = crypto.randomBytes(32); // 256-bit key
  const iv = crypto.randomBytes(16); // 128-bit IV

  const cipher = crypto.createCipheriv('aes-256-gcm', sessionKey, iv);

  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();

  logger.info('PDF encrypted with AES-256-GCM');

  return {
    encrypted,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    sessionKey: sessionKey.toString('hex'),
  };
}

export function decryptPDF(
  encrypted: Buffer,
  iv: string,
  authTag: string,
  sessionKey: string
): Buffer {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    Buffer.from(sessionKey, 'hex'),
    Buffer.from(iv, 'hex')
  );

  decipher.setAuthTag(Buffer.from(authTag, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  logger.info('PDF decrypted successfully');
  return decrypted;
}

// RSA-4096 key wrapping
export function generateRSAKeyPair(): {
  publicKey: string;
  privateKey: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 4096,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });

  return { publicKey, privateKey };
}

export function wrapKey(sessionKey: string, publicKey: string): string {
  const encrypted = crypto.publicEncrypt(
    {
      key: publicKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(sessionKey, 'hex')
  );

  return encrypted.toString('base64');
}

export function unwrapKey(wrappedKey: string, privateKey: string): string {
  const decrypted = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(wrappedKey, 'base64')
  );

  return decrypted.toString('hex');
}

// Shamir Secret Sharing
// Single polynomial generated once, evaluated at N distinct points
export class ShamirSecretSharing {
  private readonly prime = BigInt(
    '0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F'
  );

  constructor() {}

  split(secret: string, totalShares: number, threshold: number): string[] {
    const secretBigInt = BigInt('0x' + secret);

    // Generate ONE polynomial with secret as constant term
    const coefficients: bigint[] = [secretBigInt];
    for (let j = 1; j < threshold; j++) {
      coefficients.push(this.randomBigInt());
    }

    const shares: string[] = [];

    // Evaluate the SAME polynomial at x = 1, 2, ..., N
    for (let i = 0; i < totalShares; i++) {
      const x = BigInt(i + 1);
      let y = BigInt(0);
      let xPow = BigInt(1);

      for (let j = 0; j < coefficients.length; j++) {
        y = (y + coefficients[j] * xPow) % this.prime;
        xPow = (xPow * x) % this.prime;
      }

      shares.push(
        JSON.stringify({
          x: i + 1,
          y: y.toString(16),
        })
      );
    }

    return shares;
  }

  /**
   * Reconstruct secret from shares using Lagrange interpolation
   * @param shares Array of share JSON strings
   */
  reconstruct(shares: string[]): string {
    const points = shares.map((s) => JSON.parse(s)) as { x: number; y: string }[];

    let secret = BigInt(0);

    for (let i = 0; i < points.length; i++) {
      let xi = BigInt(points[i].x);
      let yi = BigInt('0x' + points[i].y);
      let basis = BigInt(1);

      for (let j = 0; j < points.length; j++) {
        if (i === j) continue;

        let xj = BigInt(points[j].x);
        let numerator = (0n - xj + this.prime) % this.prime;
        let denominator = (xi - xj + this.prime) % this.prime;
        let inverse = this.modInverse(denominator, this.prime);

        basis = (basis * numerator * inverse) % this.prime;
      }

      secret = (secret + yi * basis) % this.prime;
    }

    return secret.toString(16).padStart(64, '0');
  }

  private randomBigInt(): bigint {
    const bytes = crypto.randomBytes(32);
    return BigInt('0x' + bytes.toString('hex')) % this.prime;
  }

  private modInverse(a: bigint, m: bigint): bigint {
    let [oldR, r] = [a, m];
    let [oldS, s] = [1n, 0n];

    while (r !== 0n) {
      const quotient = oldR / r;
      [oldR, r] = [r, oldR - quotient * r];
      [oldS, s] = [s, oldS - quotient * s];
    }

    return (oldS + m) % m;
  }
}

// SHA-256 hashing
export function sha256(data: Buffer | string): string {
  const buffer = typeof data === 'string' ? Buffer.from(data) : data;
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// Generate forensic QR code data
export function generateQRData(params: {
  examId: string;
  centerId: string;
  timestamp: string;
  printHash: string;
  deviceFingerprint: string;
}): string {
  return JSON.stringify({
    v: 1, // version
    e: params.examId,
    c: params.centerId,
    t: params.timestamp,
    h: params.printHash,
    d: params.deviceFingerprint,
  });
}

// Device fingerprinting
export function generateDeviceFingerprint(
  userAgent: string,
  ip: string,
  platform: string
): string {
  return sha256(`${userAgent}|${ip}|${platform}`);
}
