import { prisma } from '../index';
import { logger } from '../utils/logger';

interface AlertInput {
  examId: string;
  alertType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  details?: Record<string, any>;
}

export class AnomalyService {
  private mlEngineUrl: string;

  constructor() {
    this.mlEngineUrl = process.env.ML_ENGINE_URL || 'http://localhost:8000';
  }

  async createAlert(input: AlertInput) {
    try {
      return await prisma.anomalyAlert.create({
        data: {
          examId: input.examId,
          alertType: input.alertType,
          severity: input.severity,
          description: input.description,
          details: input.details || {},
        },
      });
    } catch (error) {
      logger.error('Create anomaly alert error:', error);
      throw error;
    }
  }

  async scanForAnomalies(examId: string) {
    try {
      // Fetch audit logs for this exam from DB
      const auditLogs = await prisma.auditLog.findMany({
        where: { examId },
        orderBy: { timestamp: 'asc' },
        include: {
          user: { select: { role: true } },
        },
      });

      // Transform to ML engine schema
      const mlLogs = auditLogs.map((log) => {
        const hour = new Date(log.timestamp).getHours();
        const day = new Date(log.timestamp).getDay();
        const roleScore =
          log.user?.role === 'ADMIN'
            ? 4
            : log.user?.role === 'AUTHORITY'
            ? 3
            : log.user?.role === 'AUDITOR'
            ? 2
            : 1;

        return {
          user_id: log.userId || '',
          action: log.action,
          hour,
          day,
          action_count: 1,
          unique_ips: log.ipAddress ? 1 : 0,
          failed_attempts: log.action === 'USER_LOGIN' ? 0 : 0,
          time_diff_seconds: 300,
          role_score: roleScore,
          geo_variance: 0,
          timestamp: log.timestamp.toISOString(),
          ip_address: log.ipAddress || '',
        };
      });

      const response = await fetch(`${this.mlEngineUrl}/api/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exam_id: examId,
          audit_logs: mlLogs,
        }),
      });

      if (!response.ok) {
        throw new Error(
          `ML engine scan failed: ${response.status} ${response.statusText}`
        );
      }

      const result = await response.json();

      if (result.anomalies?.length > 0) {
        for (const anomaly of result.anomalies) {
          await this.createAlert({
            examId,
            alertType: anomaly.type,
            severity: anomaly.severity,
            description: anomaly.description,
            details: anomaly.details,
          });
        }
      }

      return result;
    } catch (error) {
      logger.error('Anomaly scan error:', error);
      return { anomalies: [] };
    }
  }

  async getAlerts(examId?: string, unresolvedOnly = true) {
    const where: any = {};
    if (examId) where.examId = examId;
    if (unresolvedOnly) where.isResolved = false;

    return prisma.anomalyAlert.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
  }

  async resolveAlert(alertId: string) {
    return prisma.anomalyAlert.update({
      where: { id: alertId },
      data: { isResolved: true, resolvedAt: new Date() },
    });
  }
}
