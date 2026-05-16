import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { AnomalyService } from '../services/anomaly.service';

const router = Router();
const anomalyService = new AnomalyService();

router.use(authenticate);

router.post('/scan', authorize('ADMIN', 'AUDITOR'), async (req, res) => {
  try {
    const { examId } = req.body;
    const result = await anomalyService.scanForAnomalies(examId);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Anomaly scan failed' });
  }
});

router.get('/alerts', async (req, res) => {
  try {
    const { examId, unresolved } = req.query;
    const alerts = await anomalyService.getAlerts(
      examId as string,
      unresolved !== 'false'
    );
    res.json({ alerts });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get alerts' });
  }
});

router.post('/alerts/:id/resolve', authorize('ADMIN'), async (req, res) => {
  try {
    const alert = await anomalyService.resolveAlert(req.params.id);
    res.json({ message: 'Alert resolved', alert });
  } catch (error) {
    res.status(500).json({ error: 'Failed to resolve alert' });
  }
});

export default router;
