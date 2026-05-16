import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { logger } from './utils/logger';
import authRouter from './routes/auth';
import examRouter from './routes/exams';
import auditRouter from './routes/audit';
import anomalyRouter from './routes/anomaly';
import forensicsRouter from './routes/forensics';
import printRouter from './routes/print';
import { ReconciliationService } from './services/reconciliation.service';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

export const prisma = new PrismaClient();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/', limiter);

// Stricter rate limit for auth
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: 'Too many authentication attempts' },
});

app.use('/api/auth', authLimiter);

// Routes
app.use('/api/auth', authRouter);
app.use('/api/exams', examRouter);
app.use('/api/audit', auditRouter);
app.use('/api/anomaly', anomalyRouter);
app.use('/api/forensics', forensicsRouter);
app.use('/api/spa', printRouter);

// Health check
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// Start server
async function start() {
  try {
    await prisma.$connect();
    logger.info('Database connected');

    // Initialize reconciliation service
    const reconciliationService = new ReconciliationService();

    // Start blockchain event listeners
    await reconciliationService.startEventListeners();

    // Start retry queue processor (every 5 minutes)
    const retryInterval = setInterval(async () => {
      try {
        await reconciliationService.processRetryQueue();
      } catch (error) {
        logger.error('Retry queue processing failed:', error);
      }
    }, 5 * 60 * 1000);

    app.listen(PORT, () => {
      logger.info(`Server running on port ${PORT}`);
      logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info('Blockchain event listeners started');
      logger.info('Reconciliation retry queue processor started (5min interval)');
    });

    // Cleanup on shutdown
    process.on('SIGTERM', () => {
      clearInterval(retryInterval);
      reconciliationService.stopEventListeners();
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  await prisma.$disconnect();
  process.exit(0);
});

start();
