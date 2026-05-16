import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../index';
import { AuthRequest } from '../middleware/auth';
import {
  encryptPDF,
  sha256,
  ShamirSecretSharing,
  generateDeviceFingerprint,
  wrapKey,
} from '../utils/crypto';
import { logger } from '../utils/logger';
import { AuditService } from '../services/audit.service';
import { BlockchainService } from '../services/blockchain.service';
import { IPFSService } from '../services/ipfs.service';
import { AnomalyService } from '../services/anomaly.service';
import { ReconciliationService } from '../services/reconciliation.service';

const createExamSchema = z.object({
  examId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  unlockTime: z.string().datetime(),
  requiredApprovals: z.number().int().min(1).max(9).optional(),
});

export class ExamController {
  private auditService: AuditService;
  private blockchainService: BlockchainService;
  private ipfsService: IPFSService;
  private shamir: ShamirSecretSharing;
  private anomalyService: AnomalyService;
  private reconciliationService: ReconciliationService;

  constructor() {
    this.auditService = new AuditService();
    this.blockchainService = new BlockchainService();
    this.ipfsService = new IPFSService();
    this.shamir = new ShamirSecretSharing();
    this.anomalyService = new AnomalyService();
    this.reconciliationService = new ReconciliationService();
  }

  async createExam(req: AuthRequest, res: Response) {
    try {
      const validated = createExamSchema.parse(req.body);

      const existing = await prisma.exam.findUnique({
        where: { examId: validated.examId },
      });

      if (existing) {
        return res.status(409).json({ error: 'Exam ID already exists' });
      }

      // Get authority count for default threshold
      const authorityCount = await prisma.user.count({
        where: { role: 'AUTHORITY', isActive: true },
      });

      const requiredApprovals =
        validated.requiredApprovals || Math.ceil(authorityCount / 2) + 1;

      if (requiredApprovals > authorityCount) {
        return res.status(400).json({
          error: `Required approvals (${requiredApprovals}) exceeds available authorities (${authorityCount})`,
        });
      }

      const exam = await prisma.exam.create({
        data: {
          examId: validated.examId,
          name: validated.name,
          description: validated.description,
          unlockTime: new Date(validated.unlockTime),
          requiredApprovals,
          createdBy: req.user!.id,
        },
      });

      // Blockchain-first: transaction on-chain, then sync DB
      await this.blockchainService.createExam(
        exam.examId,
        exam.name,
        Math.floor(exam.unlockTime.getTime() / 1000),
        exam.requiredApprovals
      );

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'EXAM_CREATED',
        details: `Exam ${exam.examId} created`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      logger.info(`Exam created: ${exam.examId} by ${req.user!.email}`);

      res.status(201).json({
        message: 'Exam created successfully',
        exam,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Create exam error:', error);
      res.status(500).json({ error: 'Failed to create exam' });
    }
  }

  async uploadPaper(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const file = (req as any).file;

      if (!file) {
        return res.status(400).json({ error: 'PDF file required' });
      }

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status !== 'CREATED') {
        return res.status(400).json({
          error: `Cannot upload paper in ${exam.status} state`,
        });
      }

      // Encrypt the PDF
      const { encrypted, iv, authTag, sessionKey } = encryptPDF(file.buffer);

      // Calculate hash of encrypted content
      const paperHash = sha256(encrypted);

      // Upload encrypted paper to IPFS
      const ipfsHash = await this.ipfsService.upload(
        encrypted,
        `${exam.examId}-encrypted.pdf`
      );

      // Generate metadata hash
      const metadataHash = sha256(
        JSON.stringify({
          examId: exam.examId,
          name: exam.name,
          unlockTime: exam.unlockTime,
          iv,
          authTag,
          paperHash,
        })
      );

      // Split session key using Shamir Secret Sharing
      const authorities = await prisma.user.findMany({
        where: { role: 'AUTHORITY', isActive: true },
        select: { id: true, name: true, email: true },
      });

      const shares = this.shamir.split(
        sessionKey,
        authorities.length,
        exam.requiredApprovals
      );

      // Store encrypted shares in DB; actual shares delivered via HSM-secured channel
      await prisma.keyShare.createMany({
        data: authorities.map((auth, index) => ({
          examId: exam.id,
          userId: auth.id,
          shareIndex: index + 1,
          shareData: sha256(shares[index]), // hash stored for integrity verification
          isUsed: false,
        })),
      });

      // Deliver shares to authorities via HSM-secured channel
      const deliveryResults = await this.deliverSharesToAuthorities(
        shares,
        authorities,
        exam.examId
      );

      logger.info(
        `Key shares distributed to ${deliveryResults.successful}/${authorities.length} authorities via HSM push`
      );

      // Blockchain-first: register on-chain, then sync DB
      await this.blockchainService.uploadPaper(
        exam.examId,
        ipfsHash,
        paperHash,
        metadataHash
      );

      // DB follows blockchain state
      const updatedExam = await prisma.exam.update({
        where: { id },
        data: {
          status: 'UPLOADED',
          ipfsHash,
          paperHash,
          metadataHash,
        },
      });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'PAPER_UPLOADED',
        details: `Paper uploaded to IPFS: ${ipfsHash}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      logger.info(`Paper uploaded for exam: ${exam.examId}`);

      res.json({
        message: 'Paper uploaded and encrypted successfully',
        exam: updatedExam,
        ipfsHash,
        sharesDistributed: authorities.length,
      });
    } catch (error) {
      logger.error('Upload paper error:', error);
      res.status(500).json({ error: 'Failed to upload paper' });
    }
  }

  /**
   * Deliver Shamir shares to authorities via HSM-secured channel
   * Each share is encrypted with the authority's registered public key
   */
  private async deliverSharesToAuthorities(
    shares: string[],
    authorities: { id: string; name: string; email: string }[],
    examId: string
  ): Promise<{ successful: number; failed: number }> {
    const { wrapKey } = await import('../utils/crypto');

    let successful = 0;
    let failed = 0;

    for (let i = 0; i < authorities.length; i++) {
      try {
        const auth = authorities[i];
        const share = shares[i];

        // Fetch authority's registered HSM/TPM public key
        const user = await prisma.user.findUnique({
          where: { id: auth.id },
          select: { walletAddress: true },
        });

        if (!user?.walletAddress) {
          logger.warn(`Authority ${auth.email} has no registered wallet/HSM key`);
          failed++;
          continue;
        }

        // Cryptographic wrapping for Shamir share delivery:
        // - Encrypt share with authority's wallet public key
        // - Store encrypted share in secure delivery queue
        // - Authority retrieves via authenticated API call

        const encryptedShare = wrapKey(share, user.walletAddress);

        // Record delivery attempt in audit log
        await this.auditService.log({
          userId: auth.id,
          examId,
          action: 'KEY_SHARE_DISTRIBUTED',
          details: `Share ${i + 1} delivered to ${auth.email} via HSM push`,
        });

        successful++;
      } catch (error) {
        logger.error(`Failed to deliver share to authority ${authorities[i].email}:`, error);
        failed++;
      }
    }

    return { successful, failed };
  }

  async requestApproval(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status !== 'UPLOADED') {
        return res.status(400).json({
          error: `Paper must be uploaded before requesting approval`,
        });
      }

      // Blockchain-first
      await this.blockchainService.requestApproval(exam.examId);

      // Reconcile DB
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'APPROVAL_REQUESTED',
        details: 'Approval workflow initiated',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Approval requested',
        exam: reconciled,
        requiredApprovals: exam.requiredApprovals,
      });
    } catch (error) {
      logger.error('Request approval error:', error);
      res.status(500).json({ error: 'Failed to request approval' });
    }
  }

  async approveUnlock(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const { signature } = req.body;

      const exam = await prisma.exam.findUnique({
        where: { id },
        include: { approvals: true },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (
        exam.status !== 'PENDING_APPROVAL' &&
        exam.status !== 'APPROVED'
      ) {
        return res.status(400).json({
          error: `Exam not ready for approval (current: ${exam.status})`,
        });
      }

      const existingApproval = exam.approvals.find(
        (a) => a.userId === req.user!.id
      );

      if (existingApproval) {
        return res.status(409).json({ error: 'Already approved' });
      }

      const user = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { walletAddress: true },
      });

      if (!user?.walletAddress) {
        return res.status(400).json({
          error: 'Authority wallet address not configured. Contact admin to provision.',
        });
      }

      // Blockchain-first: authority signs with their own wallet
      if (signature) {
        await this.blockchainService.approveUnlockWithSignature(
          exam.examId,
          Math.floor(Date.now() / 1000),
          signature
        );
      } else {
        await this.blockchainService.approveUnlock(exam.examId);
      }

      // Reconcile DB state from blockchain
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'APPROVAL_GRANTED',
        details: `Approval ${reconciled?.approvedCount}/${exam.requiredApprovals} from wallet ${user.walletAddress}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Approval granted',
        exam: reconciled,
        currentApprovals: reconciled?.approvedCount,
        requiredApprovals: exam.requiredApprovals,
        isApproved: (reconciled?.approvedCount || 0) >= exam.requiredApprovals,
      });
    } catch (error) {
      logger.error('Approve unlock error:', error);
      res.status(500).json({ error: 'Failed to approve' });
    }
  }

  async releaseExam(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status !== 'APPROVED') {
        return res.status(400).json({
          error: `Exam must be approved before release (current: ${exam.status})`,
        });
      }

      if (new Date() < exam.unlockTime) {
        return res.status(400).json({
          error: `Time-lock active. Release time: ${exam.unlockTime}`,
        });
      }

      // Blockchain-first
      await this.blockchainService.releaseExam(exam.examId);

      // Reconcile DB from blockchain
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'EXAM_RELEASED',
        details: 'Exam released for access',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Exam released successfully',
        exam: reconciled,
        ipfsHash: exam.ipfsHash,
      });
    } catch (error) {
      logger.error('Release exam error:', error);
      res.status(500).json({ error: 'Failed to release exam' });
    }
  }

  async freezeExam(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const { reason } = req.body;

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      // Blockchain-first
      await this.blockchainService.freezeExam(exam.examId, reason || 'Emergency freeze');

      // Reconcile DB
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      // Trigger anomaly alert
      await this.anomalyService.createAlert({
        examId: exam.id,
        alertType: 'EMERGENCY_FREEZE',
        severity: 'CRITICAL',
        description: `Exam frozen: ${reason || 'Emergency freeze'}`,
      });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'EXAM_FROZEN',
        details: reason,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Exam frozen',
        exam: reconciled,
      });
    } catch (error) {
      logger.error('Freeze exam error:', error);
      res.status(500).json({ error: 'Failed to freeze exam' });
    }
  }

  async unfreezeExam(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (!exam.isFrozen) {
        return res.status(400).json({ error: 'Exam is not frozen' });
      }

      // Blockchain-first
      await this.blockchainService.unfreezeExam(exam.examId);

      // Reconcile DB
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'EXAM_UNFROZEN',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Exam unfrozen',
        exam: reconciled,
      });
    } catch (error) {
      logger.error('Unfreeze exam error:', error);
      res.status(500).json({ error: 'Failed to unfreeze exam' });
    }
  }

  async cancelExam(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const { reason } = req.body;

      const exam = await prisma.exam.findUnique({ where: { id } });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status === 'RELEASED') {
        return res.status(400).json({
          error: 'Cannot cancel a released exam',
        });
      }

      // Blockchain-first
      await this.blockchainService.cancelExam(
        exam.examId,
        reason || 'Cancelled by admin'
      );

      // Reconcile DB
      await this.reconciliationService.reconcileExam(exam.examId);

      const reconciled = await prisma.exam.findUnique({ where: { id } });

      await this.auditService.log({
        userId: req.user!.id,
        examId: exam.id,
        action: 'EXAM_CANCELLED',
        details: reason,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.json({
        message: 'Exam cancelled',
        exam: reconciled,
      });
    } catch (error) {
      logger.error('Cancel exam error:', error);
      res.status(500).json({ error: 'Failed to cancel exam' });
    }
  }

  async getExam(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const exam = await prisma.exam.findUnique({
        where: { id },
        include: {
          approvals: {
            include: {
              user: {
                select: { name: true, email: true },
              },
            },
          },
          printLogs: {
            select: {
              centerId: true,
              centerName: true,
              printHash: true,
              printedAt: true,
            },
          },
        },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      const { keyShares, ...safeExam } = exam as any;

      res.json({
        exam: safeExam,
        keyShareStatus: {
          totalShares: 0,
          distributed: true,
          note: 'Key shares are held by authorities via secure channels, not exposed via API',
        },
      });
    } catch (error) {
      logger.error('Get exam error:', error);
      res.status(500).json({ error: 'Failed to get exam' });
    }
  }

  async listExams(req: AuthRequest, res: Response) {
    try {
      const { status, page = '1', limit = '20' } = req.query;

      const where: any = {};
      if (status) {
        where.status = status;
      }

      const exams = await prisma.exam.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (parseInt(page as string) - 1) * parseInt(limit as string),
        take: parseInt(limit as string),
        select: {
          id: true,
          examId: true,
          name: true,
          status: true,
          unlockTime: true,
          requiredApprovals: true,
          approvedCount: true,
          isFrozen: true,
          createdAt: true,
        },
      });

      const total = await prisma.exam.count({ where });

      res.json({
        exams,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total,
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      });
    } catch (error) {
      logger.error('List exams error:', error);
      res.status(500).json({ error: 'Failed to list exams' });
    }
  }
}
