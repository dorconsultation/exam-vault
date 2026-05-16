import { prisma } from '../index';
import { BlockchainService } from './blockchain.service';
import { logger } from '../utils/logger';
import { EventEmitter } from 'events';

const EXAM_STATE_MAP: Record<number, string> = {
  0: 'CREATED',
  1: 'UPLOADED',
  2: 'PENDING_APPROVAL',
  3: 'APPROVED',
  4: 'RELEASED',
  5: 'FROZEN',
  6: 'CANCELLED',
};

interface ReconciliationJob {
  id: string;
  examId: string;
  attempts: number;
  maxAttempts: number;
  createdAt: Date;
  nextRetryAt: Date;
  error?: string;
}

export class ReconciliationService {
  private blockchainService: BlockchainService;
  private eventEmitter: EventEmitter;
  private isListening: boolean = false;

  constructor() {
    this.blockchainService = new BlockchainService();
    this.eventEmitter = new EventEmitter();
  }

  async reconcileExam(examId: string): Promise<void> {
    try {
      const onChain = await this.blockchainService.getExam(examId);

      const dbExam = await prisma.exam.findUnique({
        where: { examId },
      });

      if (!dbExam) {
        logger.warn(`Exam ${examId} exists on-chain but not in DB`);
        return;
      }

      const chainState = EXAM_STATE_MAP[Number(onChain[6])] || dbExam.status;
      const chainFrozen = onChain[7] as boolean;
      const chainApprovedCount = Number(onChain[4]);

      const needsUpdate =
        dbExam.status !== chainState ||
        dbExam.isFrozen !== chainFrozen ||
        dbExam.approvedCount !== chainApprovedCount;

      if (needsUpdate) {
        await prisma.exam.update({
          where: { examId },
          data: {
            status: chainState as any,
            isFrozen: chainFrozen,
            approvedCount: chainApprovedCount,
          },
        });

        logger.info(
          `Reconciled exam ${examId}: DB ${dbExam.status} -> ${chainState}`
        );

        this.eventEmitter.emit('exam:reconciled', {
          examId,
          oldState: dbExam.status,
          newState: chainState,
        });
      }
    } catch (error) {
      logger.error(`Reconciliation failed for exam ${examId}:`, error);
      await this.queueForRetry(examId, error instanceof Error ? error.message : 'Unknown error');
      throw error;
    }
  }

  async reconcileAll(): Promise<void> {
    const exams = await prisma.exam.findMany({
      select: { examId: true },
    });

    for (const exam of exams) {
      await this.reconcileExam(exam.examId);
    }
  }

  async queueForRetry(examId: string, error: string): Promise<void> {
    const existing = await prisma.systemConfig.findFirst({
      where: { key: `reconciliation_queue:${examId}` },
    });

    let attempts = 0;
    if (existing) {
      const job = JSON.parse(existing.value) as ReconciliationJob;
      attempts = job.attempts;
    }

    if (attempts >= 5) {
      logger.error(`Exam ${examId} reconciliation failed after 5 attempts, moving to dead-letter`);
      await this.moveToDeadLetter(examId, error);
      return;
    }

    const job: ReconciliationJob = {
      id: `recon-${examId}-${Date.now()}`,
      examId,
      attempts: attempts + 1,
      maxAttempts: 5,
      createdAt: new Date(),
      nextRetryAt: new Date(Date.now() + Math.pow(2, attempts) * 60000), // Exponential backoff
      error,
    };

    await prisma.systemConfig.upsert({
      where: { key: `reconciliation_queue:${examId}` },
      create: {
        key: `reconciliation_queue:${examId}`,
        value: JSON.stringify(job),
        description: `Reconciliation retry job for exam ${examId}`,
      },
      update: {
        value: JSON.stringify(job),
        updatedAt: new Date(),
      },
    });

    logger.info(
      `Queued reconciliation retry for exam ${examId} (attempt ${attempts + 1}/5)`
    );
  }

  async processRetryQueue(): Promise<void> {
    const queueItems = await prisma.systemConfig.findMany({
      where: {
        key: { startsWith: 'reconciliation_queue:' },
      },
    });

    for (const item of queueItems) {
      const job = JSON.parse(item.value) as ReconciliationJob;

      if (new Date() >= job.nextRetryAt) {
        try {
          await this.reconcileExam(job.examId);
          // Remove from queue on success
          await prisma.systemConfig.delete({
            where: { key: item.key },
          });
          logger.info(`Successfully reconciled exam ${job.examId} from retry queue`);
        } catch (error) {
          await this.queueForRetry(
            job.examId,
            error instanceof Error ? error.message : 'Retry failed'
          );
        }
      }
    }
  }

  async moveToDeadLetter(examId: string, error: string): Promise<void> {
    await prisma.systemConfig.create({
      data: {
        key: `dead_letter:${examId}`,
        value: JSON.stringify({
          examId,
          error,
          createdAt: new Date(),
        }),
        description: `Dead-letter reconciliation job for exam ${examId}`,
      },
    });

    await prisma.systemConfig.delete({
      where: { key: `reconciliation_queue:${examId}` },
    });

    logger.error(`Exam ${examId} moved to dead-letter queue: ${error}`);
  }

  async startEventListeners(): Promise<void> {
    if (this.isListening) {
      logger.warn('Event listeners already running');
      return;
    }

    this.isListening = true;
    logger.info('Starting blockchain event listeners...');

    // Listen for exam events on-chain
    try {
      const contract = this.blockchainService.getContract();

      contract.on('ExamCreated', (examId: string, _name: string, _createdBy: string, _timestamp: number) => {
        logger.info(`Event: ExamCreated - ${examId}`);
        this.reconcileExam(examId).catch(e => logger.error('Reconciliation failed:', e));
      });

      contract.on('PaperUploaded', (examId: string, _ipfsHash: string, _paperHash: string) => {
        logger.info(`Event: PaperUploaded - ${examId}`);
        this.reconcileExam(examId).catch(e => logger.error('Reconciliation failed:', e));
      });

      contract.on('ApprovalGranted', (examId: string, _authority: string, _count: number, _required: number) => {
        logger.info(`Event: ApprovalGranted - ${examId}`);
        this.reconcileExam(examId).catch(e => logger.error('Reconciliation failed:', e));
      });

      contract.on('ExamReleased', (examId: string, _releasedAt: number) => {
        logger.info(`Event: ExamReleased - ${examId}`);
        this.reconcileExam(examId).catch(e => logger.error('Reconciliation failed:', e));
      });

      contract.on('ExamFrozen', (examId: string, _frozenBy: string, _reason: string) => {
        logger.info(`Event: ExamFrozen - ${examId}`);
        this.reconcileExam(examId).catch(e => logger.error('Reconciliation failed:', e));
      });

      logger.info('Blockchain event listeners started successfully');
    } catch (error) {
      logger.error('Failed to start blockchain event listeners:', error);
      this.isListening = false;
    }
  }

  stopEventListeners(): void {
    this.isListening = false;
    logger.info('Blockchain event listeners stopped');
  }

  assertBlockchainFirst<T>(
    blockchainTx: Promise<T>,
    dbOperation: () => Promise<void>,
    context: string
  ): Promise<T> {
    return blockchainTx.then(async (result) => {
      await dbOperation();
      return result;
    });
  }
}
