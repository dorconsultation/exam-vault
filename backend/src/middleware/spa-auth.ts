import { Request, Response, NextFunction } from 'express';
import { prisma } from '../index';
import { logger } from '../utils/logger';
import { TpmVerificationService } from '../services/tpm-verification.service';

export interface SpaRequest extends Request {
  spa?: {
    centerId: string;
    agentId: string;
    attested: boolean;
  };
}

const tpmVerification = new TpmVerificationService();

export async function spaAuth(
  req: SpaRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const centerId = req.headers['x-spa-center-id'] as string;
    const agentId = req.headers['x-spa-agent-id'] as string;
    const attestation = req.headers['x-spa-attestation'] as string;

    if (!centerId || !agentId) {
      return res.status(401).json({
        error: 'SPA authentication required: missing center-id or agent-id',
      });
    }

    // Verify SPA is registered and active
    const spa = await prisma.printCenter.findFirst({
      where: {
        centerId,
        isActive: true,
        agents: {
          some: {
            agentId,
            isActive: true,
          },
        },
      },
      include: {
        agents: {
          where: { agentId },
        },
      },
    });

    if (!spa) {
      logger.warn(`SPA authentication failed: unknown center ${centerId} or agent ${agentId}`);
      return res.status(401).json({
        error: 'Invalid SPA credentials',
      });
    }

    // Verify TPM attestation if provided
    let attested = false;
    if (attestation) {
      try {
        const attestationData = JSON.parse(Buffer.from(attestation, 'base64').toString());

        // Get registered TPM public key for this agent
        const agent = spa.agents[0];
        const registeredPublicKey = agent.tpmPublicKey || '';

        // Perform real cryptographic verification
        const verification = await tpmVerification.verifyAttestation(
          attestationData,
          registeredPublicKey
        );

        if (!verification.valid) {
          logger.warn(
            `TPM attestation verification failed for agent ${agentId}: ${verification.errors.join(', ')}`
          );
          return res.status(401).json({
            error: 'TPM attestation verification failed',
            details: verification.errors,
          });
        }

        attested = true;
        logger.info(`TPM attestation verified for agent ${agentId}`);
      } catch (e) {
        logger.warn(`Invalid attestation format from agent ${agentId}: ${e}`);
        return res.status(401).json({
          error: 'Invalid attestation format',
        });
      }
    }

    req.spa = {
      centerId,
      agentId,
      attested,
    };

    next();
  } catch (error) {
    logger.error('SPA authentication error:', error);
    res.status(500).json({ error: 'SPA authentication failed' });
  }
}
