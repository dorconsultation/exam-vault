import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { AuditService } from '../services/audit.service';

const router = Router();
const auditService = new AuditService();

router.use(authenticate);

router.get('/logs', authorize('ADMIN', 'AUDITOR'), async (req, res) => {
  try {
    const { examId, userId, action, limit, offset } = req.query;

    const logs = await auditService.getLogs({
      examId: examId as string,
      userId: userId as string,
      action: action as string,
      limit: limit ? parseInt(limit as string) : 50,
      offset: offset ? parseInt(offset as string) : 0,
    });

    res.json({ logs });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve audit logs' });
  }
});

router.get('/exam/:examId', authorize('ADMIN', 'AUDITOR'), async (req, res) => {
  try {
    const logs = await auditService.getLogs({
      examId: req.params.examId,
      limit: 100,
    });

    res.json({ logs });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve exam audit logs' });
  }
});

export default router;
