import { Router } from 'express';
import multer from 'multer';
import { ExamController } from '../controllers/exam.controller';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();
const controller = new ExamController();

// Multer config for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
  },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  },
});

// All routes require authentication
router.use(authenticate);

// Exam CRUD
router.post('/', authorize('ADMIN'), controller.createExam);
router.get('/', controller.listExams);
router.get('/:id', controller.getExam);

// Paper management
router.post(
  '/:id/upload',
  authorize('ADMIN'),
  upload.single('paper'),
  controller.uploadPaper
);
router.post('/:id/request-approval', authorize('ADMIN'), controller.requestApproval);

// Approval workflow
router.post('/:id/approve', authorize('AUTHORITY', 'ADMIN'), controller.approveUnlock);
router.post('/:id/release', controller.releaseExam);

// Emergency operations
router.post('/:id/freeze', authorize('ADMIN', 'AUTHORITY'), controller.freezeExam);
router.post('/:id/unfreeze', authorize('ADMIN'), controller.unfreezeExam);
router.post('/:id/cancel', authorize('ADMIN'), controller.cancelExam);

export default router;
