import { Router } from 'express';
import { PrintController } from '../controllers/print.controller';
import { authenticate, authorize } from '../middleware/auth';
import { spaAuth } from '../middleware/spa-auth';

const router = Router();
const controller = new PrintController();

// SPA registration (mTLS authenticated)
router.post('/register', spaAuth, controller.registerSpa);

// Job polling for print centers
router.get('/jobs/pending', spaAuth, controller.getPendingJobs);

// Dry-run polling for hardware certification
router.get('/dry-runs/pending', spaAuth, controller.getPendingDryRuns);
router.post('/dry-runs/report', spaAuth, controller.reportDryRunResult);

// Paper download (encrypted)
router.get('/paper/:ipfsHash', spaAuth, controller.downloadPaper);

// Key share retrieval
router.get('/keys/share', spaAuth, controller.getKeyShare);

// Key shares batch retrieval for M-of-N reconstruction
router.get('/keys/shares', spaAuth, controller.getKeyShare);

// Job completion reporting
router.post('/jobs/:jobId/complete', spaAuth, controller.reportJobComplete);

// Backward Walk Validation Fixes
// 1. Spoiled Print Workflow
router.post('/spoiled-print', authenticate, authorize('INVIGILATOR', 'ADMIN'), controller.requestSpoledPrint);

// 2. Ad-Hoc Emergency Print
router.post('/emergency-print', authenticate, authorize('INVIGILATOR', 'ADMIN'), controller.emergencyPrint);

// 3. Pre-Cache Encrypted Payload
router.get('/precache', spaAuth, controller.preCachePayload);

// 4. Hardware Certification / Dry-Run
router.post('/hardware-dry-run', authenticate, authorize('ADMIN'), controller.hardwareDryRun);

// 5. Decryption Verification Ceremony
router.post('/verification-ceremony', authenticate, authorize('AUDITOR', 'ADMIN'), controller.decryptionVerificationCeremony);
router.post('/verification-ceremony/:ceremonyId/complete', authenticate, authorize('AUDITOR', 'ADMIN'), controller.completeVerificationCeremony);
router.get('/verification-sample/:token', controller.getVerificationSample);

// Admin endpoints for SPA management
router.get('/centers', authenticate, authorize('ADMIN'), controller.listCenters);
router.get('/centers/:centerId/status', authenticate, authorize('ADMIN'), controller.getCenterStatus);
router.post('/centers/:centerId/jobs', authenticate, authorize('ADMIN'), controller.createPrintJob);
router.get('/jobs', authenticate, authorize('ADMIN', 'AUDITOR'), controller.listJobs);

// Fleet management endpoints
router.get('/hardware-dry-runs', authenticate, authorize('ADMIN'), controller.getAllDryRuns);
router.get('/hardware-dry-runs/:id', authenticate, authorize('ADMIN'), controller.getDryRunStatus);
router.post('/tpm/baseline', authenticate, authorize('ADMIN'), controller.registerPcrBaseline);

// Authority substitution endpoints
router.get('/substitutions', authenticate, authorize('ADMIN'), controller.getSubstitutions);
router.post('/authority/substitution', authenticate, authorize('ADMIN'), controller.requestSubstitution);
router.post('/authority/substitution/:requestId/execute', authenticate, authorize('ADMIN'), controller.executeSubstitution);
router.post('/authority/substitution/:requestId/cancel', authenticate, authorize('ADMIN'), controller.cancelSubstitution);

export default router;
