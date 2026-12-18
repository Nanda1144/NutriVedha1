import { Request, Response } from 'express';
import {
  AppError,
  audit,
  badRequest,
  forbidden,
  getAuth,
  sendCreated,
  sendNoContent,
  sendOk,
  unauthorized,
} from '@nutrivedha/shared';
import * as reportService from '../services/report.service.js';

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // fall through to comma split
    }
  }
  return trimmed.split(',').map((part) => part.trim()).filter(Boolean);
}

function actor(req: Request) {
  try {
    return getAuth(req);
  } catch {
    throw unauthorized('Authentication required.');
  }
}

export async function uploadReportHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const file = req.file;
  if (!file) throw badRequest('File is required. Attach multipart field "file".');
  const report = await reportService.uploadReport({
    userId: auth.userId,
    file,
    reportTitle: String(req.body.reportTitle ?? ''),
    reportType: String(req.body.reportType ?? ''),
    reportDate: typeof req.body.reportDate === 'string' && req.body.reportDate ? req.body.reportDate : undefined,
    tags: parseTags(req.body.tags),
    ip: req.ip,
  });
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'MEDICAL_REPORT_UPLOAD',
    targetType: 'medical_report',
    targetId: report.id,
    description: `Uploaded encrypted medical report: ${report.reportTitle}`,
    ip: req.ip,
    userAgent: req.header('user-agent'),
  });
  sendCreated(res, report);
}

export async function listReportsHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const reports = await reportService.listReports(auth.userId, {
    search: typeof req.query.search === 'string' ? req.query.search : typeof req.query.query === 'string' ? req.query.query : undefined,
    reportType: typeof req.query.reportType === 'string' ? req.query.reportType : undefined,
  });
  sendOk(res, reports, 200, { total: reports.length });
}

export async function getReportMetaHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const file = await reportService.getReportFileForOwner(req.params.id, auth.userId);
  sendOk(res, file.metadata);
}

export async function downloadReportHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const file = await reportService.getReportFileForOwner(req.params.id, auth.userId, req.ip);
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'MEDICAL_REPORT_VIEW',
    targetType: 'medical_report',
    targetId: req.params.id,
    description: 'Viewed decrypted medical report',
    ip: req.ip,
  });
  res.setHeader('Content-Type', file.fileType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(file.buffer);
}

export async function deleteReportHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const result = await reportService.deleteReport(req.params.id, auth.userId);
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'MEDICAL_REPORT_DELETE',
    targetType: 'medical_report',
    targetId: req.params.id,
    description: 'Deleted medical report and revoked grants',
    ip: req.ip,
  });
  sendNoContent(res);
}

export async function createGrantHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const { granteeType, granteeId, expiresAt, accessNote } = req.body ?? {};
  if (!granteeType || !granteeId) throw badRequest('granteeType and granteeId are required.');
  const grant = await reportService.createGrant(req.params.id, auth.userId, {
    granteeType: String(granteeType),
    granteeId: String(granteeId),
    expiresAt: expiresAt ? String(expiresAt) : undefined,
    accessNote: accessNote ? String(accessNote) : undefined,
  });
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'MEDICAL_REPORT_GRANT',
    targetType: 'medical_report',
    targetId: req.params.id,
    description: `Granted ${grant.granteeType} access to report`,
    metadata: { grantId: grant.id, granteeId: grant.granteeId },
    ip: req.ip,
  });
  sendCreated(res, grant);
}

export async function listGrantsHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const grants = await reportService.listGrants(req.params.id, auth.userId);
  sendOk(res, grants, 200, { total: grants.length });
}

export async function updateGrantHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const status = String(req.body?.status ?? '');
  if (!status) throw badRequest('status is required.');
  const grant = await reportService.updateGrant(req.params.id, req.params.grantId, auth.userId, status);
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'MEDICAL_REPORT_GRANT_UPDATE',
    targetType: 'medical_report',
    targetId: req.params.id,
    description: `Updated report grant status to ${grant.status}`,
    metadata: { grantId: grant.id },
    ip: req.ip,
  });
  sendOk(res, grant);
}

export function assertInternal(req: Request): void {
  if (!req.header('x-internal-service-token')) throw unauthorized('Internal service token required.');
}

export function handleKnownError(error: unknown, res: Response, next: (err: unknown) => void): void {
  if (error instanceof AppError) {
    next(error);
    return;
  }
  if (error instanceof Error && error.message.includes('Unsupported file type')) {
    next(badRequest(error.message));
    return;
  }
  next(error);
}

export { forbidden };
