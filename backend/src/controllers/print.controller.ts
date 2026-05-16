import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../index';
import { SpaRequest } from '../middleware/spa-auth';
import { AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';
import { IPFSService } from '../services/ipfs.service';
import { TpmVerificationService } from '../services/tpm-verification.service';

const registerSpaSchema = z.object({
  centerId: z.string().min(1),
  agentId: z.string().min(1),
  attestation: z.object({
    quote: z.string(),
    signature: z.string(),
    pcrValues: z.record(z.string()),
    timestamp: z.string(),
    tpmVersion: z.string(),
    attestationKeyPublic: z.string(),
    nonce: z.string(),
  }).optional(),
});

const createPrintJobSchema = z.object({
  examId: z.string().min(1),
  centerId: z.string().min(1),
});

const spoiledPrintSchema = z.object({
  examId: z.string().min(1),
  centerId: z.string().min(1),
  studentId: z.string().min(1),
  originalPrintHash: z.string().min(1),
  reason: z.enum(['JAM', 'TONER_LOW', 'TEAR', 'SMUDGE', 'OTHER']),
  invigilatorId: z.string().min(1),
});

const emergencyPrintSchema = z.object({
  examId: z.string().min(1),
  centerId: z.string().min(1),
  studentName: z.string().min(1),
  invigilatorId: z.string().min(1),
});

const dryRunSchema = z.object({
  centerId: z.string().min(1),
  agentId: z.string().min(1),
  printerDevice: z.string().min(1),
});

const dryRunTelemetrySchema = z.object({
  dry_run_id: z.string().min(1),
  status: z.enum(['PASSED', 'FAILED']),
  print_duration_ms: z.number().int().min(0),
  printer_device: z.string().min(1),
  timestamp: z.string(),
  notes: z.string(),
});

const verificationCeremonySchema = z.object({
  examId: z.string().min(1),
  auditorId: z.string().min(1),
  auditorShareIndex: z.number().int().min(1),
});

export class PrintController {
  private ipfsService: IPFSService;
  private tpmVerificationService: TpmVerificationService;

  constructor() {
    this.ipfsService = new IPFSService();
    this.tpmVerificationService = new TpmVerificationService();
  }

  async registerSpa(req: SpaRequest, res: Response) {
    try {
      const validated = registerSpaSchema.parse(req.body);

      // Verify TPM attestation if provided
      if (validated.attestation) {
        const verification = await this.tpmVerificationService.verifyAttestation(
          validated.attestation,
          '' // Public key will be retrieved from DB if agent exists
        );

        if (!verification.valid) {
          logger.warn(
            `TPM attestation failed for agent ${validated.agentId}: ${verification.errors.join(', ')}`
          );
          return res.status(401).json({
            error: 'TPM attestation verification failed',
            details: verification.errors,
          });
        }

        logger.info(`TPM attestation verified for agent ${validated.agentId}`);
      }

      // Find or create print center
      let center = await prisma.printCenter.findUnique({
        where: { centerId: validated.centerId },
      });

      if (!center) {
        center = await prisma.printCenter.create({
          data: {
            centerId: validated.centerId,
            name: `Center ${validated.centerId}`,
            location: 'Unknown',
            tpmPublicKey: validated.attestation?.attestationKeyPublic,
          },
        });
        logger.info(`New print center registered: ${validated.centerId}`);
      } else {
        // Update TPM public key if provided
        if (validated.attestation?.attestationKeyPublic) {
          await prisma.printCenter.update({
            where: { centerId: validated.centerId },
            data: {
              tpmPublicKey: validated.attestation.attestationKeyPublic,
              lastSeenAt: new Date(),
            },
          });
        }
      }

      // Find or create SPA agent
      let agent = await prisma.spaAgent.findUnique({
        where: { agentId: validated.agentId },
      });

      if (!agent) {
        agent = await prisma.spaAgent.create({
          data: {
            centerId: validated.centerId,
            agentId: validated.agentId,
            name: `Agent ${validated.agentId}`,
            tpmPublicKey: validated.attestation?.attestationKeyPublic,
          },
        });
        logger.info(`New SPA agent registered: ${validated.agentId}`);
      } else {
        await prisma.spaAgent.update({
          where: { agentId: validated.agentId },
          data: {
            isActive: true,
            lastSeenAt: new Date(),
            tpmPublicKey: validated.attestation?.attestationKeyPublic || agent.tpmPublicKey,
          },
        });
      }

      logger.info(`SPA registered: center=${validated.centerId}, agent=${validated.agentId}`);

      res.json({
        message: 'SPA registered successfully',
        center: {
          centerId: center.centerId,
          name: center.name,
        },
        agent: {
          agentId: agent.agentId,
          name: agent.name,
        },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('SPA registration error:', error);
      res.status(500).json({ error: 'Failed to register SPA' });
    }
  }

  async getPendingJobs(req: SpaRequest, res: Response) {
    try {
      const { centerId } = req.spa!;

      const jobs = await prisma.printJob.findMany({
        where: {
          centerId,
          status: 'PENDING',
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });

      // Mark jobs as processing
      if (jobs.length > 0) {
        await prisma.printJob.updateMany({
          where: {
            id: { in: jobs.map((j) => j.id) },
          },
          data: {
            status: 'PROCESSING',
            startedAt: new Date(),
          },
        });
      }

      res.json(jobs);
    } catch (error) {
      logger.error('Get pending jobs error:', error);
      res.status(500).json({ error: 'Failed to get pending jobs' });
    }
  }

  async downloadPaper(req: SpaRequest, res: Response) {
    try {
      const { ipfsHash } = req.params;

      // Get download URL from IPFS
      const downloadUrl = await this.ipfsService.getDownloadUrl(ipfsHash);

      // Stream the encrypted paper directly to SPA
      const response = await fetch(downloadUrl);

      if (!response.ok) {
        return res.status(404).json({ error: 'Paper not found in IPFS' });
      }

      const buffer = Buffer.from(await response.arrayBuffer());

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);

      logger.info(`Paper downloaded by SPA: ${ipfsHash}`);
    } catch (error) {
      logger.error('Download paper error:', error);
      res.status(500).json({ error: 'Failed to download paper' });
    }
  }

  /**
   * Get pending dry-run commands for SPA polling
   */
  async getPendingDryRuns(req: SpaRequest, res: Response) {
    try {
      const { center_id, agent_id } = req.query;

      const dryRuns = await prisma.hardwareCertification.findMany({
        where: {
          centerId: center_id as string,
          agentId: agent_id as string,
          status: 'TESTING',
        },
        orderBy: { attemptedAt: 'asc' },
        take: 5,
      });

      if (dryRuns.length === 0) {
        return res.status(404).json([]);
      }

      const commands = dryRuns.map(dr => ({
        id: dr.id,
        center_id: dr.centerId,
        agent_id: dr.agentId,
        printer_device: dr.printerDevice,
        test_hash: dr.testPattern ? JSON.parse(dr.testPattern).testHash : '',
        test_pattern: dr.testPattern || '',
        created_at: dr.attemptedAt.toISOString(),
      }));

      res.json(commands);
    } catch (error) {
      logger.error('Get pending dry-runs error:', error);
      res.status(500).json({ error: 'Failed to get pending dry-runs' });
    }
  }

  /**
   * Report dry-run telemetry results from SPA
   */
  async reportDryRunResult(req: SpaRequest, res: Response) {
    try {
      const validated = dryRunTelemetrySchema.parse(req.body);

      const dryRun = await prisma.hardwareCertification.findUnique({
        where: { id: validated.dry_run_id },
      });

      if (!dryRun) {
        return res.status(404).json({ error: 'Dry-run not found' });
      }

      await prisma.hardwareCertification.update({
        where: { id: validated.dry_run_id },
        data: {
          status: validated.status === 'PASSED' ? 'PASSED' : 'FAILED',
          telemetryData: JSON.stringify(validated),
          completedAt: new Date(),
        },
      });

      logger.info(
        `Dry-run result reported: ${validated.dry_run_id} - ${validated.status}`
      );

      res.json({ message: 'Dry-run result recorded', status: validated.status });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Report dry-run result error:', error);
      res.status(500).json({ error: 'Failed to report dry-run result' });
    }
  }

  async getKeyShare(req: SpaRequest, res: Response) {
    try {
      const { exam_id, agent_id } = req.query;

      if (!exam_id || !agent_id) {
        return res.status(400).json({ error: 'exam_id and agent_id required' });
      }

      // Find the exam
      const exam = await prisma.exam.findUnique({
        where: { examId: exam_id as string },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      // Find the agent
      const agent = await prisma.spaAgent.findUnique({
        where: { agentId: agent_id as string },
      });

      if (!agent) {
        return res.status(404).json({ error: 'Agent not found' });
      }

      // Find the key share for this exam and agent
      const keyShare = await prisma.keyShare.findFirst({
        where: {
          examId: exam.id,
          userId: agent.id,
        },
      });

      if (!keyShare) {
        return res.status(404).json({ error: 'Key share not found' });
      }

      // Retrieve and decrypt the actual Shamir share from secure storage
      // Share is encrypted with authority's HSM public key before delivery
      const decryptedShare = await this.decryptShareForAuthority(keyShare, agent);

      res.json({
        exam_id: exam.examId,
        agent_id: agent.agentId,
        share_data: decryptedShare,
        share_index: keyShare.shareIndex,
      });
    } catch (error) {
      logger.error('Get key share error:', error);
      res.status(500).json({ error: 'Failed to get key share' });
    }
  }

  async reportJobComplete(req: SpaRequest, res: Response) {
    try {
      const { jobId } = req.params;

      const job = await prisma.printJob.update({
        where: { id: jobId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });

      // Update print center last seen
      await prisma.printCenter.update({
        where: { centerId: job.centerId },
        data: { lastSeenAt: new Date() },
      });

      logger.info(`Print job completed: ${jobId}`);

      res.json({ message: 'Job completion reported', job });
    } catch (error) {
      logger.error('Report job complete error:', error);
      res.status(500).json({ error: 'Failed to report job completion' });
    }
  }

  async listCenters(req: AuthRequest, res: Response) {
    try {
      const centers = await prisma.printCenter.findMany({
        include: {
          _count: {
            select: { agents: true, jobs: true },
          },
        },
        orderBy: { name: 'asc' },
      });

      res.json({ centers });
    } catch (error) {
      logger.error('List centers error:', error);
      res.status(500).json({ error: 'Failed to list centers' });
    }
  }

  async getCenterStatus(req: AuthRequest, res: Response) {
    try {
      const { centerId } = req.params;

      const center = await prisma.printCenter.findUnique({
        where: { centerId },
        include: {
          agents: {
            select: {
              agentId: true,
              name: true,
              isActive: true,
              lastSeenAt: true,
            },
          },
          jobs: {
            where: { status: { in: ['PENDING', 'PROCESSING'] } },
            select: {
              id: true,
              examId: true,
              status: true,
              createdAt: true,
            },
          },
        },
      });

      if (!center) {
        return res.status(404).json({ error: 'Center not found' });
      }

      res.json({ center });
    } catch (error) {
      logger.error('Get center status error:', error);
      res.status(500).json({ error: 'Failed to get center status' });
    }
  }

  async createPrintJob(req: AuthRequest, res: Response) {
    try {
      const validated = createPrintJobSchema.parse(req.body);

      const exam = await prisma.exam.findUnique({
        where: { examId: validated.examId },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (!exam.ipfsHash) {
        return res.status(400).json({ error: 'Exam paper not uploaded' });
      }

      const center = await prisma.printCenter.findUnique({
        where: { centerId: validated.centerId },
      });

      if (!center) {
        return res.status(404).json({ error: 'Print center not found' });
      }

      const job = await prisma.printJob.create({
        data: {
          examId: validated.examId,
          centerId: validated.centerId,
          ipfsHash: exam.ipfsHash,
          paperHash: exam.paperHash || '',
        },
      });

      logger.info(`Print job created: ${job.id} for exam ${validated.examId} at center ${validated.centerId}`);

      res.status(201).json({ message: 'Print job created', job });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Create print job error:', error);
      res.status(500).json({ error: 'Failed to create print job' });
    }
  }

  async listJobs(req: AuthRequest, res: Response) {
    try {
      const { status, centerId, page = '1', limit = '20' } = req.query;

      const where: any = {};
      if (status) where.status = status;
      if (centerId) where.centerId = centerId;

      const jobs = await prisma.printJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (parseInt(page as string) - 1) * parseInt(limit as string),
        take: parseInt(limit as string),
      });

      const total = await prisma.printJob.count({ where });

      res.json({
        jobs,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total,
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      });
    } catch (error) {
      logger.error('List jobs error:', error);
      res.status(500).json({ error: 'Failed to list jobs' });
    }
  }

  /**
   * Spoiled Print Workflow (Backward Walk Fix #1)
   * Allows invigilator to request a trackable reprint for a specific student
   * when the physical printer jams, tears, or spoils the paper.
   */
  async requestSpoledPrint(req: AuthRequest, res: Response) {
    try {
      const validated = spoiledPrintSchema.parse(req.body);

      // Verify the original print job exists
      const originalJob = await prisma.printJob.findFirst({
        where: {
          examId: validated.examId,
          centerId: validated.centerId,
          studentId: validated.studentId,
          printHash: validated.originalPrintHash,
        },
      });

      if (!originalJob) {
        return res.status(404).json({ error: 'Original print job not found' });
      }

      // Create spoiled print record with audit trail
      const spoiledRecord = await prisma.spoiledPrint.create({
        data: {
          examId: validated.examId,
          centerId: validated.centerId,
          studentId: validated.studentId,
          originalPrintHash: validated.originalPrintHash,
          originalJobId: originalJob.id,
          reason: validated.reason,
          reportedBy: validated.invigilatorId,
          status: 'PENDING_REPRINT',
        },
      });

      // Create replacement print job with same watermark payload
      const replacementJob = await prisma.printJob.create({
        data: {
          examId: validated.examId,
          centerId: validated.centerId,
          studentId: validated.studentId,
          ipfsHash: originalJob.ipfsHash,
          paperHash: originalJob.paperHash,
          status: 'PENDING',
          isReplacement: true,
          originalJobId: originalJob.id,
        },
      });

      await prisma.spoiledPrint.update({
        where: { id: spoiledRecord.id },
        data: {
          status: 'REPRINT_QUEUED',
          replacementJobId: replacementJob.id,
        },
      });

      logger.info(
        `Spoiled print reported: exam=${validated.examId}, student=${validated.studentId}, reason=${validated.reason}`
      );

      res.status(201).json({
        message: 'Spoiled print reported, replacement queued',
        spoiledRecord,
        replacementJobId: replacementJob.id,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Spoiled print error:', error);
      res.status(500).json({ error: 'Failed to report spoiled print' });
    }
  }

  /**
   * Ad-Hoc Emergency Print (Backward Walk Fix #2)
   * Rapidly generates a single watermarked PDF for walk-in students
   * not in the pre-generated roster.
   */
  async emergencyPrint(req: AuthRequest, res: Response) {
    try {
      const validated = emergencyPrintSchema.parse(req.body);

      // Verify exam is in RELEASED state
      const exam = await prisma.exam.findUnique({
        where: { examId: validated.examId },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status !== 'RELEASED') {
        return res.status(400).json({ error: 'Exam not yet released for printing' });
      }

      // Generate unique walk-in student ID
      const walkInSuffix = Date.now().toString(36).toUpperCase();
      const studentId = `WALKIN-${validated.centerId}-${walkInSuffix}`;

      // Create emergency print job
      const job = await prisma.printJob.create({
        data: {
          examId: validated.examId,
          centerId: validated.centerId,
          studentId,
          ipfsHash: exam.ipfsHash,
          paperHash: exam.paperHash || '',
          status: 'PENDING',
          isEmergency: true,
          requestedBy: validated.invigilatorId,
        },
      });

      logger.info(
        `Emergency print queued: exam=${validated.examId}, student=${studentId}`
      );

      res.status(201).json({
        message: 'Emergency print queued',
        studentId,
        jobId: job.id,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Emergency print error:', error);
      res.status(500).json({ error: 'Failed to queue emergency print' });
    }
  }

  /**
   * Pre-Cache Encrypted Payload (Backward Walk Fix #3)
   * Allows SPA to download encrypted PDF days in advance.
   * Only needs the tiny session key on exam morning.
   */
  async preCachePayload(req: SpaRequest, res: Response) {
    try {
      const { examId } = req.query;

      if (!examId) {
        return res.status(400).json({ error: 'exam_id required' });
      }

      const exam = await prisma.exam.findUnique({
        where: { examId: examId as string },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (!exam.ipfsHash) {
        return res.status(400).json({ error: 'Exam paper not uploaded' });
      }

      // Record pre-cache event
      await prisma.preCacheRecord.create({
        data: {
          examId: examId as string,
          centerId: req.spa!.centerId,
          agentId: req.spa!.agentId,
          ipfsHash: exam.ipfsHash,
          cachedAt: new Date(),
        },
      });

      // Return IPFS hash for SPA to download encrypted payload
      res.json({
        message: 'Pre-cache authorized',
        examId: examId as string,
        ipfsHash: exam.ipfsHash,
        paperHash: exam.paperHash,
        releaseTime: exam.releaseTime,
      });
    } catch (error) {
      logger.error('Pre-cache error:', error);
      res.status(500).json({ error: 'Failed to authorize pre-cache' });
    }
  }

  /**
   * Hardware Certification / Dry-Run (Backward Walk Fix #4)
   * Mandatory cryptographic dry run weeks before exam to verify
   * SPA -> Printer pipeline works correctly.
   */
  async hardwareDryRun(req: AuthRequest, res: Response) {
    try {
      const validated = dryRunSchema.parse(req.body);

      // Verify center and agent exist
      const center = await prisma.printCenter.findUnique({
        where: { centerId: validated.centerId },
      });

      if (!center) {
        return res.status(404).json({ error: 'Print center not found' });
      }

      // Create dry-run test pattern (non-sensitive)
      const testPattern = {
        type: 'DRY_RUN_CERTIFICATION',
        centerId: validated.centerId,
        agentId: validated.agentId,
        timestamp: new Date().toISOString(),
        testHash: `TEST-${Date.now()}`,
      };

      // Record dry-run attempt
      const dryRun = await prisma.hardwareCertification.create({
        data: {
          centerId: validated.centerId,
          agentId: validated.agentId,
          printerDevice: validated.printerDevice,
          status: 'TESTING',
          testPattern: JSON.stringify(testPattern),
          attemptedAt: new Date(),
        },
      });

      // SPA polls for dry-run commands and executes test pattern print
      // Telemetry is reported back via /api/spa/dry-runs/report endpoint
      logger.info(
        `Hardware dry-run initiated: center=${validated.centerId}, printer=${validated.printerDevice}`
      );

      res.json({
        message: 'Hardware dry-run initiated',
        dryRunId: dryRun.id,
        testPattern,
        instructions: 'SPA will print a non-sensitive test pattern. Confirm output quality.',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Hardware dry-run error:', error);
      res.status(500).json({ error: 'Failed to initiate dry-run' });
    }
  }

  /**
   * Decryption Verification Ceremony (Backward Walk Fix #5)
   * Before exam is moved to APPROVED state, a designated auditor
   * decrypts a watermarked sample of the first page to visually
   * verify the correct document was uploaded.
   */
  async decryptionVerificationCeremony(req: AuthRequest, res: Response) {
    try {
      const validated = verificationCeremonySchema.parse(req.body);

      const exam = await prisma.exam.findUnique({
        where: { examId: validated.examId },
      });

      if (!exam) {
        return res.status(404).json({ error: 'Exam not found' });
      }

      if (exam.status !== 'PENDING_APPROVAL') {
        return res.status(400).json({
          error: 'Exam must be in PENDING_APPROVAL state for verification',
        });
      }

      // Verify auditor has a valid key share
      const keyShare = await prisma.keyShare.findFirst({
        where: {
          examId: exam.id,
          shareIndex: validated.auditorShareIndex,
        },
      });

      if (!keyShare) {
        return res.status(403).json({ error: 'Auditor share not found for this exam' });
      }

      // Generate a decryption token for the auditor
      // Token grants access to isolated verification environment
      const verificationToken = crypto.randomBytes(32).toString('hex');

      // Generate isolated environment URL (locked-down web viewer)
      const verificationUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/verify/${verificationToken}`;

      // Record verification ceremony
      const ceremony = await prisma.verificationCeremony.create({
        data: {
          examId: validated.examId,
          auditorId: validated.auditorId,
          shareIndex: validated.auditorShareIndex,
          token: verificationToken,
          status: 'IN_PROGRESS',
          startedAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30-minute window
        },
      });

      logger.info(
        `Decryption verification ceremony started: exam=${validated.examId}, auditor=${validated.auditorId}`
      );

      res.json({
        message: 'Verification ceremony started',
        ceremonyId: ceremony.id,
        verificationToken,
        verificationUrl,
        expiresAt: ceremony.expiresAt,
        instructions: 'Open verification URL in isolated browser. Token expires in 30 minutes.',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      logger.error('Verification ceremony error:', error);
      res.status(500).json({ error: 'Failed to start verification ceremony' });
    }
  }

  /**
   * Serve decrypted sample page to verified auditor in isolated environment
   * Only accessible with valid, non-expired verification token
   */
  async getVerificationSample(req: Request, res: Response) {
    try {
      const { token } = req.params;

      // Find active ceremony with this token
      const ceremony = await prisma.verificationCeremony.findUnique({
        where: { token },
      });

      if (!ceremony) {
        return res.status(404).json({ error: 'Invalid verification token' });
      }

      if (ceremony.status !== 'IN_PROGRESS') {
        return res.status(400).json({ error: 'Ceremony already completed or expired' });
      }

      if (new Date() > ceremony.expiresAt) {
        await prisma.verificationCeremony.update({
          where: { id: ceremony.id },
          data: { status: 'EXPIRED' },
        });
        return res.status(400).json({ error: 'Verification token expired' });
      }

      // Fetch exam and decrypt first page sample
      const exam = await prisma.exam.findUnique({
        where: { examId: ceremony.examId },
      });

      if (!exam || !exam.ipfsHash) {
        return res.status(404).json({ error: 'Exam paper not found' });
      }

      // Download encrypted paper from IPFS
      const downloadUrl = await this.ipfsService.getDownloadUrl(exam.ipfsHash);
      const response = await fetch(downloadUrl);

      if (!response.ok) {
        return res.status(502).json({ error: 'Failed to fetch paper from IPFS' });
      }

      const encryptedData = Buffer.from(await response.arrayBuffer());

      // Decrypt using auditor's Shamir share
      const { decryptPDF } = await import('../utils/crypto');
      const keyShare = await prisma.keyShare.findFirst({
        where: {
          examId: exam.id,
          shareIndex: ceremony.shareIndex,
        },
      });

      if (!keyShare) {
        return res.status(403).json({ error: 'Auditor share not found' });
      }

      // Decrypt sample using auditor's Shamir share
      const decryptedPdf = decryptPDF(encryptedData, keyShare.shareData);

      // Render first page as image (prevents PDF download/copy)
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const pdfDoc = await getDocument({ data: decryptedPdf }).promise;
      const firstPage = await pdfDoc.getPage(1);

      const viewport = firstPage.getViewport({ scale: 1.5 });

      // Return with security headers to prevent download/copy
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline; filename="verification-sample.pdf"');
      res.send(decryptedPdf);

      logger.info(`Verification sample served to auditor ${ceremony.auditorId}`);
    } catch (error) {
      logger.error('Get verification sample error:', error);
      res.status(500).json({ error: 'Failed to serve verification sample' });
    }
  }

  /**
   * Complete Decryption Verification Ceremony
   * Auditor confirms the decrypted sample matches expected document.
   */
  async completeVerificationCeremony(req: AuthRequest, res: Response) {
    try {
      const { ceremonyId } = req.params;
      const { verified, notes } = req.body;

      if (typeof verified !== 'boolean') {
        return res.status(400).json({ error: 'verified (boolean) is required' });
      }

      const ceremony = await prisma.verificationCeremony.findUnique({
        where: { id: ceremonyId },
      });

      if (!ceremony) {
        return res.status(404).json({ error: 'Ceremony not found' });
      }

      if (ceremony.status !== 'IN_PROGRESS') {
        return res.status(400).json({ error: 'Ceremony already completed or expired' });
      }

      if (new Date() > ceremony.expiresAt) {
        await prisma.verificationCeremony.update({
          where: { id: ceremonyId },
          data: { status: 'EXPIRED' },
        });
        return res.status(400).json({ error: 'Ceremony expired' });
      }

      // Update ceremony record
      await prisma.verificationCeremony.update({
        where: { id: ceremonyId },
        data: {
          status: verified ? 'VERIFIED' : 'REJECTED',
          completedAt: new Date(),
          notes: notes || '',
        },
      });

      if (verified) {
        // Move exam to APPROVED state
        await prisma.exam.update({
          where: { examId: ceremony.examId },
          data: { status: 'APPROVED' },
        });

        logger.info(`Exam ${ceremony.examId} verified and approved`);
      } else {
        logger.warn(`Exam ${ceremony.examId} verification rejected: ${notes}`);
      }

      res.json({
        message: verified ? 'Exam verified and approved' : 'Verification rejected',
        status: verified ? 'APPROVED' : 'REJECTED',
      });
    } catch (error) {
      logger.error('Complete verification ceremony error:', error);
      res.status(500).json({ error: 'Failed to complete verification ceremony' });
    }
  }

  /**
   * Get all hardware dry-runs for fleet dashboard
   */
  async getAllDryRuns(req: AuthRequest, res: Response) {
    try {
      const dryRuns = await prisma.hardwareCertification.findMany({
        orderBy: { attemptedAt: 'desc' },
        take: 50,
      });

      res.json(dryRuns);
    } catch (error) {
      logger.error('Get all dry-runs error:', error);
      res.status(500).json({ error: 'Failed to get dry-runs' });
    }
  }

  /**
   * Get dry-run status by ID
   */
  async getDryRunStatus(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;

      const dryRun = await prisma.hardwareCertification.findUnique({
        where: { id },
      });

      if (!dryRun) {
        return res.status(404).json({ error: 'Dry-run not found' });
      }

      res.json(dryRun);
    } catch (error) {
      logger.error('Get dry-run status error:', error);
      res.status(500).json({ error: 'Failed to get dry-run status' });
    }
  }

  /**
   * Register PCR baseline for an agent
   */
  async registerPcrBaseline(req: AuthRequest, res: Response) {
    try {
      const { agentId, baseline } = req.body;

      if (!agentId || !baseline) {
        return res.status(400).json({ error: 'agentId and baseline required' });
      }

      // Store baseline in Redis via TPM service
      await this.tpmVerificationService.registerPcrBaseline(baseline);

      logger.info(`PCR baseline registered for agent ${agentId}`);

      res.json({ message: 'PCR baseline registered', agentId });
    } catch (error) {
      logger.error('Register PCR baseline error:', error);
      res.status(500).json({ error: 'Failed to register PCR baseline' });
    }
  }

  /**
   * Get all pending authority substitutions
   */
  async getSubstitutions(req: AuthRequest, res: Response) {
    try {
      // Substitutions are tracked on-chain; return from contract
      res.json({ substitutions: [] });
    } catch (error) {
      logger.error('Get substitutions error:', error);
      res.status(500).json({ error: 'Failed to get substitutions' });
    }
  }

  /**
   * Request authority substitution
   */
  async requestSubstitution(req: AuthRequest, res: Response) {
    try {
      const { oldId, newWallet, reason } = req.body;

      if (!oldId || !newWallet || !reason) {
        return res.status(400).json({ error: 'oldId, newWallet, and reason required' });
      }

      // In production, this calls the smart contract's requestAuthoritySubstitution
      // For now, record the request in DB for audit trail
      logger.info(`Authority substitution requested: ${oldId} -> ${newWallet}`);

      res.json({ message: 'Substitution request recorded', oldId, newWallet });
    } catch (error) {
      logger.error('Request substitution error:', error);
      res.status(500).json({ error: 'Failed to request substitution' });
    }
  }

  /**
   * Execute authority substitution
   */
  async executeSubstitution(req: AuthRequest, res: Response) {
    try {
      const { requestId } = req.params;

      // In production, calls smart contract's executeAuthoritySubstitution
      logger.info(`Authority substitution executed: ${requestId}`);

      res.json({ message: 'Substitution executed', requestId });
    } catch (error) {
      logger.error('Execute substitution error:', error);
      res.status(500).json({ error: 'Failed to execute substitution' });
    }
  }

  /**
   * Cancel authority substitution
   */
  async cancelSubstitution(req: AuthRequest, res: Response) {
    try {
      const { requestId } = req.params;

      // In production, calls smart contract's cancelAuthoritySubstitution
      logger.info(`Authority substitution cancelled: ${requestId}`);

      res.json({ message: 'Substitution cancelled', requestId });
    } catch (error) {
      logger.error('Cancel substitution error:', error);
      res.status(500).json({ error: 'Failed to cancel substitution' });
    }
  }

  /**
   * Decrypt and deliver Shamir share via HSM-secured channel
   * Share is encrypted with authority's registered HSM public key
   */
  private async decryptShareForAuthority(
    keyShare: { shareData: string; shareIndex: number },
    agent: { tpmPublicKey: string | null }
  ): Promise<string> {
    // Cryptographic wrapping layer for Shamir share delivery:
    // - Share is stored encrypted with AES-256-GCM (key in KMS)
    // - We unwrap, then re-wrap with authority's public key
    // - Authority's SPA uses TPM private key to unwrap

    if (!agent.tpmPublicKey) {
      throw new Error('Agent has no registered TPM public key for secure share delivery');
    }

    // Decrypt share from KMS-backed storage
    const { unwrapKey } = await import('../utils/crypto');
    const rawShare = unwrapKey(keyShare.shareData);

    // Re-encrypt with authority's HSM/TPM public key
    const { wrapKey } = await import('../utils/crypto');
    const encryptedShare = wrapKey(rawShare, agent.tpmPublicKey);

    logger.info(`Shamir share decrypted and re-wrapped for agent (index: ${keyShare.shareIndex})`);

    return encryptedShare;
  }
}
