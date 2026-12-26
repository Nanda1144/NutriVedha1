import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler,
  audit,
  badRequest,
  logger,
  requireInternal,
  sendCreated,
  sendOk,
} from '@nutrivedha/shared';
import * as reportService from '../services/report.service.js';
import { sanitizeFileName } from '../utils/crypto.js';

const SAFE_CONTENT_TYPES: Record<string, string> = {
  'application/pdf': 'application/pdf',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
};

function safeContentType(raw: unknown): string {
  const value = String(raw ?? '').split(';')[0].trim().toLowerCase();
  return SAFE_CONTENT_TYPES[value] ?? 'application/octet-stream';
}

const resolveSchema = z.object({
  userId: z.string().min(1).max(100),
  reportId: z.string().min(1).max(100),
}).strict();

const saveScreeningSchema = z.object({
  userId: z.string().min(1).max(100),
  aiRequestId: z.string().min(1).max(100).optional(),
  imageBase64: z.string().min(1).max(8 * 1024 * 1024),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileName: z.string().max(255).optional(),
  reportTitle: z.string().max(255).optional(),
  reportType: z.string().max(100).optional(),
  tags: z.array(z.string().max(100)).max(20).optional(),
}).strict();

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
      logger.info('Internal medical report list requested', {
        requestId: req.header('x-request-id') ?? randomUUID(),
        providerType,
        providerId,
      });
      const reports = await reportService.listReportsForProvider(patientId, providerType, providerId);
      res.setHeader('Cache-Control', 'no-store');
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
      const file = await reportService.getReportForProvider(
        req.params.id,
        providerType,
        providerId,
        req.ip,
      );
      await audit({
        actorId: file.providerUserId ?? file.providerId,
        actorRole: providerType.trim().toUpperCase(),
        action: 'MEDICAL_REPORT_PROVIDER_VIEW',
        targetType: 'medical_report',
        targetId: req.params.id,
        description: 'Viewed decrypted medical report through an active consent grant',
        metadata: { providerId: file.providerId },
        ip: req.ip,
        userAgent: req.header('user-agent'),
      });
      const safeName = sanitizeFileName(file.fileName || 'report');
      res.setHeader('Content-Type', safeContentType(file.fileType));
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Content-Length', String(file.buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200);
      await pipeline(Readable.from(file.buffer), res);
    }),
  );

  router.post(
    '/reports/resolve',
    requireInternal,
    asyncHandler(async (req, res) => {
      const parsed = resolveSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('userId and reportId are required.');
      const report = await reportService.getReportFileForOwner(
        parsed.data.reportId,
        parsed.data.userId,
        req.ip,
      );
      res.setHeader('Cache-Control', 'no-store');
      sendOk(res, {
        id: parsed.data.reportId,
        fileName: report.fileName,
        fileType: report.fileType,
        fileSizeBytes: report.buffer.length,
        contentBase64: report.buffer.toString('base64'),
      });
    }),
  );

  router.post(
    '/reports/ai-screening',
    requireInternal,
    asyncHandler(async (req, res) => {
      const parsed = saveScreeningSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw badRequest('Invalid AI screening vault payload.');
      }
      const report = await reportService.saveAiScreeningImage(parsed.data);
      res.setHeader('Cache-Control', 'no-store');
      sendCreated(res, report);
    }),
  );

  return router;
}
