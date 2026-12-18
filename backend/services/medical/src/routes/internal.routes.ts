import { Router } from 'express';
import { asyncHandler, badRequest, requireInternal, sendOk } from '@nutrivedha/shared';
import * as reportService from '../services/report.service.js';

export function createInternalRouter(): Router {
  const router = Router();

  router.get(
    '/reports',
    requireInternal,
    asyncHandler(async (req, res) => {
      const patientId = String(req.query.patientId ?? '');
      const providerType = String(req.query.providerType ?? '');
      const providerId = String(req.query.providerId ?? '');
      if (!patientId || !providerType || !providerId) {
        throw badRequest('patientId, providerType and providerId are required.');
      }
      const reports = await reportService.listReportsForProvider(patientId, providerType, providerId);
      sendOk(res, reports, 200, { total: reports.length });
    }),
  );

  router.get(
    '/reports/:id',
    requireInternal,
    asyncHandler(async (req, res) => {
      const providerType = String(req.query.providerType ?? '');
      const providerId = String(req.query.providerId ?? '');
      if (!providerType || !providerId) {
        throw badRequest('providerType and providerId are required.');
      }
      const report = await reportService.getReportForProvider(
        req.params.id,
        providerType,
        providerId,
        req.ip,
      );
      sendOk(res, report);
    }),
  );

  return router;
}
