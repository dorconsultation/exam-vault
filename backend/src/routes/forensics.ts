import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { prisma } from '../index';
import { sha256 } from '../utils/crypto';

const router = Router();

router.use(authenticate);

router.post('/verify', authorize('ADMIN', 'AUDITOR'), async (req, res) => {
  try {
    const { qrCodeData, paperContent } = req.body;

    if (!qrCodeData && !paperContent) {
      return res.status(400).json({
        error: 'Provide either QR code data or paper content for verification',
      });
    }

    let result: any = { verified: false };

    if (qrCodeData) {
      const qrData = JSON.parse(qrCodeData);
      const exam = await prisma.exam.findFirst({
        where: { examId: qrData.e },
      });

      if (exam) {
        const printLog = await prisma.printLog.findFirst({
          where: { printHash: qrData.h },
        });

        result = {
          verified: true,
          exam: {
            examId: exam.examId,
            name: exam.name,
            status: exam.status,
          },
          printLog: printLog
            ? {
                centerId: printLog.centerId,
                centerName: printLog.centerName,
                printedAt: printLog.printedAt,
                deviceFingerprint: printLog.deviceFingerprint,
              }
            : null,
        };
      }
    }

    if (paperContent) {
      const contentHash = sha256(paperContent);
      const exam = await prisma.exam.findFirst({
        where: { paperHash: contentHash },
      });

      result.hashMatch = !!exam;
      if (exam) {
        result.exam = {
          examId: exam.examId,
          name: exam.name,
          status: exam.status,
        };
      }
    }

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Verification failed' });
  }
});

router.get('/chain/:hash', async (req, res) => {
  try {
    const printLog = await prisma.printLog.findUnique({
      where: { printHash: req.params.hash },
      include: {
        exam: {
          select: { examId: true, name: true, status: true },
        },
      },
    });

    if (!printLog) {
      return res.status(404).json({ error: 'Print hash not found' });
    }

    res.json({
      chainOfCustody: {
        exam: printLog.exam,
        center: {
          id: printLog.centerId,
          name: printLog.centerName,
        },
        printHash: printLog.printHash,
        qrCodeData: printLog.qrCodeData,
        deviceFingerprint: printLog.deviceFingerprint,
        printedAt: printLog.printedAt,
        printedBy: printLog.printedBy,
      },
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve chain of custody' });
  }
});

export default router;
