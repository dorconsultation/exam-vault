import { prisma } from '../index';
import { logger } from '../utils/logger';

interface AuditLogInput {
  userId?: string;
  examId?: string;
  action: string;
  details?: string;
  ipAddress?: string;
  userAgent?: string;
}

export class AuditService {
  async log(input: AuditLogInput) {
    try {
      await prisma.auditLog.create({
        data: {
          userId: input.userId,
          examId: input.examId,
          action: input.action,
          details: input.details,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
        },
      });
    } catch (error) {
      logger.error('Audit log error:', error);
    }
  }

  async getLogs(options: {
    examId?: string;
    userId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }) {
    const where: any = {};
    if (options.examId) where.examId = options.examId;
    if (options.userId) where.userId = options.userId;
    if (options.action) where.action = options.action;

    return prisma.auditLog.findMany({
      where,
      orderBy: { timestamp: 'desc' },
      take: options.limit || 50,
      skip: options.offset || 0,
      include: {
        user: {
          select: { name: true, email: true, role: true },
        },
        exam: {
          select: { examId: true, name: true },
        },
      },
    });
  }
}
