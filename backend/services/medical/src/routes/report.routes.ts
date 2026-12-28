import multer from 'multer';
import { NextFunction, Request, Response, Router } from 'express';
import {
  asyncHandler,
  AuthedRequest,
  badRequest,
  forbidden,
  requireAuthRole,
  requireInternal,
  requireRole,
  resolveAuth,
  unauthorized,
} from '@nutrivedha/shared';
import * as controller from '../controllers/report.controller.js';
import { reportUpload } from '../middleware/upload.js';

function requireMedicalReader(req: Request, res: Response, next: NextFunction): void {
  const auth = resolveAuth(req);
  if (auth) {
    (req as AuthedRequest).auth = auth;
    requireRole('USER', 'DOCTOR', 'NUTRITIONIST')(req, res, next);
    return;
  }
  if (!req.header('x-internal-service-token')) {
    requireAuthRole('USER', 'DOCTOR', 'NUTRITIONIST')(req, res, next);
    return;
  }
  requireInternal(req, res, (error?: unknown) => {
    if (error) {
      next(error);
      return;
    }
    const userId =
      req.header('x-provider-id') ??
      req.header('x-provider-user-id') ??
      req.header('x-user-id') ??
      (typeof req.query.providerId === 'string' ? req.query.providerId : undefined);
    const role =
      req.header('x-provider-role') ??
      req.header('x-provider-type') ??
      req.header('x-user-role') ??
      (typeof req.query.providerType === 'string' ? req.query.providerType : undefined);
    if (!userId || !role) {
      next(unauthorized('Trusted provider identity is required.'));
      return;
    }
    const normalizedRole = role.trim().toUpperCase();
    if (normalizedRole !== 'DOCTOR' && normalizedRole !== 'NUTRITIONIST') {
      next(forbidden('Trusted provider identity requires a provider role.'));
      return;
    }
    (req as AuthedRequest).auth = {
      userId,
      role: normalizedRole,
      permissions: [],
    };
    requireRole('DOCTOR', 'NUTRITIONIST')(req, res, next);
  });
}

export function createReportRouter(): Router {
  const router = Router();
  const requireUser = requireAuthRole('USER');

  const uploadWithErrors = (req: unknown, res: unknown, next: (err?: unknown) => void) => {
    reportUpload.single('file')(req as never, res as never, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(badRequest('File exceeds maximum allowed size of 5MB.'));
          return;
        }
        next(badRequest('Invalid multipart upload. Attach a single file in field "file".'));
        return;
      }
      if (err instanceof Error && err.message.startsWith('Unsupported file type')) {
        next(badRequest(err.message));
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  router.post('/reports/upload', requireUser, uploadWithErrors, asyncHandler(controller.uploadReportHandler));
  router.post('/reports', requireUser, uploadWithErrors, asyncHandler(controller.uploadReportHandler));
  router.get('/reports', requireUser, asyncHandler(controller.listReportsHandler));
  router.get('/reports/:id/meta', requireUser, asyncHandler(controller.getReportMetaHandler));
  router.get('/reports/:id', requireMedicalReader, asyncHandler(controller.downloadReportHandler));
  router.delete('/reports/:id', requireUser, asyncHandler(controller.deleteReportHandler));
  router.post('/reports/:id/grants', requireUser, asyncHandler(controller.createGrantHandler));
  router.get('/reports/:id/grants', requireUser, asyncHandler(controller.listGrantsHandler));
  router.patch('/reports/:id/grants/:grantId', requireUser, asyncHandler(controller.updateGrantHandler));

  return router;
}
