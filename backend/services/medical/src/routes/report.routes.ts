import multer from 'multer';
import { Router } from 'express';
import { asyncHandler, requireAuth } from '@nutrivedha/shared';
import * as controller from '../controllers/report.controller.js';
import { reportUpload } from '../middleware/upload.js';

export function createReportRouter(): Router {
  const router = Router();

  const uploadWithErrors = (req: unknown, res: unknown, next: (err?: unknown) => void) => {
    reportUpload.single('file')(req as never, res as never, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(new Error('File exceeds maximum allowed size of 5MB.'));
          return;
        }
        next(err);
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  router.post('/reports/upload', requireAuth, uploadWithErrors, asyncHandler(controller.uploadReportHandler));
  router.post('/reports', requireAuth, uploadWithErrors, asyncHandler(controller.uploadReportHandler));
  router.get('/reports', requireAuth, asyncHandler(controller.listReportsHandler));
  router.get('/reports/:id/meta', requireAuth, asyncHandler(controller.getReportMetaHandler));
  router.get('/reports/:id', requireAuth, asyncHandler(controller.downloadReportHandler));
  router.delete('/reports/:id', requireAuth, asyncHandler(controller.deleteReportHandler));
  router.post('/reports/:id/grants', requireAuth, asyncHandler(controller.createGrantHandler));
  router.get('/reports/:id/grants', requireAuth, asyncHandler(controller.listGrantsHandler));
  router.patch('/reports/:id/grants/:grantId', requireAuth, asyncHandler(controller.updateGrantHandler));

  return router;
}
