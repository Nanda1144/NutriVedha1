import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  AppError,
  audit,
  badRequest,
  forbidden,
  getAuth,
  parseOrThrow,
  parsePaginationMeta,
  sendCreated,
  sendNoContent,
  sendOk,
  unauthorized,
} from '@nutrivedha/shared';
import * as reportService from '../services/report.service.js';
import { sanitizeFileName } from '../utils/crypto.js';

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

function singleQueryValue(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function optionalQueryText(maxLength: number) {
  return z.preprocess((value) => {
    const single = singleQueryValue(value);
    if (typeof single === 'string') {
      const trimmed = single.trim();
      return trimmed || undefined;
    }
    return single;
  }, z.string().max(maxLength).optional());
}

function optionalQueryInteger(min: number, max?: number) {
  const numberSchema = max === undefined
    ? z.number().int().min(min)
    : z.number().int().min(min).max(max);
  return z.preprocess((value) => {
    const single = singleQueryValue(value);
    if (single === undefined || single === null) return undefined;
    if (typeof single === 'string') {
      const trimmed = single.trim();
      if (!trimmed) return undefined;
      if (!/^\d+$/.test(trimmed)) return single;
      return Number(trimmed);
    }
    return single;
  }, numberSchema.optional());
}

const listReportsQuerySchema = z.object({
  search: optionalQueryText(200),
  query: optionalQueryText(200),
  q: optionalQueryText(200),
  reportType: optionalQueryText(100),
  type: optionalQueryText(100),
  report_type: optionalQueryText(100),
  date: optionalQueryText(30),
  dateFrom: optionalQueryText(30),
  fromDate: optionalQueryText(30),
  startDate: optionalQueryText(30),
  from: optionalQueryText(30),
  reportDateFrom: optionalQueryText(30),
  dateTo: optionalQueryText(30),
  toDate: optionalQueryText(30),
  endDate: optionalQueryText(30),
  to: optionalQueryText(30),
  reportDateTo: optionalQueryText(30),
  sort: optionalQueryText(60),
  sortBy: optionalQueryText(60),
  sort_by: optionalQueryText(60),
  order: optionalQueryText(20),
  sortOrder: optionalQueryText(20),
  sort_order: optionalQueryText(20),
  page: optionalQueryInteger(1),
  limit: optionalQueryInteger(1, 100),
  pageSize: optionalQueryInteger(1, 100),
  offset: optionalQueryInteger(0),
});

function resolveListPagination(query: z.output<typeof listReportsQuerySchema>) {
  const limit = query.limit ?? query.pageSize ?? 20;
  const offset = query.offset ?? ((query.page ?? 1) - 1) * limit;
  if (query.offset !== undefined && query.page !== undefined && query.offset !== (query.page - 1) * limit) {
    throw badRequest('offset must match page and limit.');
  }
  const page = query.page ?? Math.floor(offset / limit) + 1;
  return { page, limit, offset };
}

function actor(req: Request) {
  try {
    return getAuth(req);
  } catch {
    throw unauthorized('Authentication required.');
  }
}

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
  const query = parseOrThrow(listReportsQuerySchema, req.query ?? {});
  const { page, limit, offset } = resolveListPagination(query);
  const { items, total } = await reportService.listReports(auth.userId, {
    search: query.search ?? query.query ?? query.q,
    reportType: query.reportType ?? query.type ?? query.report_type,
    date: query.date,
    dateFrom: query.dateFrom ?? query.fromDate ?? query.startDate ?? query.from ?? query.reportDateFrom,
    dateTo: query.dateTo ?? query.toDate ?? query.endDate ?? query.to ?? query.reportDateTo,
    sortBy: query.sortBy ?? query.sort ?? query.sort_by,
    sortOrder: query.order ?? query.sortOrder ?? query.sort_order,
    limit,
    offset,
  });
  sendOk(res, items, 200, {
    ...parsePaginationMeta(total, page, limit),
    totalPages: Math.ceil(total / limit),
  });
}

export async function getReportMetaHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const file = await reportService.getReportFileForOwner(req.params.id, auth.userId);
  sendOk(res, file.metadata);
}

export async function downloadReportHandler(req: Request, res: Response): Promise<void> {
  const auth = actor(req);
  const isProvider = auth.role === 'DOCTOR' || auth.role === 'NUTRITIONIST';
  const file = isProvider
    ? await reportService.getReportFileForProvider(req.params.id, auth.userId, auth.role, req.ip)
    : await reportService.getReportFileForOwner(req.params.id, auth.userId, req.ip);
  await audit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: isProvider ? 'MEDICAL_REPORT_PROVIDER_VIEW' : 'MEDICAL_REPORT_VIEW',
    targetType: 'medical_report',
    targetId: req.params.id,
    description: isProvider
      ? 'Viewed decrypted medical report through an active consent grant'
      : 'Viewed decrypted medical report',
    ip: req.ip,
  });
  const safeName = sanitizeFileName(file.fileName || 'report');
  res.setHeader('Content-Type', safeContentType(file.fileType));
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  res.setHeader('Content-Length', String(file.buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200);
  await pipeline(Readable.from(file.buffer), res);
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
