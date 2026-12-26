import { AppError, badRequest, conflict, db, forbidden, logger, notFound, notify } from '@nutrivedha/shared';
import { decryptBuffer, encryptBuffer, sanitizeFileName } from '../utils/crypto.js';
import { config } from '../config/env.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!UUID_PATTERN.test(text)) throw badRequest(`${label} must be a valid UUID.`);
  return text;
}

type ProviderType = 'DOCTOR' | 'NUTRITIONIST';

function normalizeProviderType(value: unknown, label = 'providerType'): ProviderType {
  const role = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (role !== 'DOCTOR' && role !== 'NUTRITIONIST') {
    throw badRequest(`${label} must be DOCTOR or NUTRITIONIST.`);
  }
  return role;
}

function normalizeExpiresAt(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw badRequest('expiresAt must be a valid ISO timestamp.');
  const value = raw.trim();
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw badRequest('expiresAt must be a valid ISO timestamp.');
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw badRequest('expiresAt must be a valid ISO timestamp.');
  const [, month, day] = value.slice(0, 10).split('-').map(Number);
  const parsed = new Date(timestamp);
  if (value.endsWith('Z') && (parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day)) {
    throw badRequest('expiresAt must be a valid ISO timestamp.');
  }
  return new Date(timestamp).toISOString();
}

function normalizeAccessNote(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw badRequest('accessNote must be a string.');
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (cleaned.length > 500) throw badRequest('accessNote must be 500 characters or fewer.');
  return cleaned;
}

interface ProviderIdentity {
  id: string;
  userId: string | null;
}

async function resolveApprovedProvider(providerType: ProviderType, providerId: string, failure: 'notFound' | 'forbidden'): Promise<ProviderIdentity> {
  const value = typeof providerId === 'string' ? providerId.trim() : '';
  if (!value) throw badRequest('providerId is required.');
  const table = providerType === 'DOCTOR' ? 'doctor_profiles' : 'nutritionist_profiles';
  const row = await db.one<{ id: string; user_id: string | null }>(
    `SELECT id, user_id FROM ${table}
      WHERE (id::text = $1 OR user_id::text = $1) AND verification_status = 'APPROVED'
      LIMIT 1`,
    [value],
  );
  if (!row) {
    if (failure === 'notFound') throw notFound('Approved provider not found.');
    throw forbidden('Provider identity could not be verified.');
  }
  return { id: row.id, userId: row.user_id ?? null };
}

interface ReportRow {
  id: string;
  user_id: string;
  report_title: string;
  report_type: string;
  report_date: string | null;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  encrypted_data: string;
  iv: string;
  auth_tag: string;
  wrapped_data_key: string | null;
  wrapped_key_iv: string | null;
  wrapped_key_auth_tag: string | null;
  key_version: number;
  encryption_algorithm: string;
  preview_snippet: string | null;
  tags: string[];
  uploaded_at: string | Date;
  updated_at: string | Date;
}

type ReportMetadataRow = Pick<
  ReportRow,
  | 'id'
  | 'user_id'
  | 'report_title'
  | 'report_type'
  | 'report_date'
  | 'file_name'
  | 'file_type'
  | 'file_size_bytes'
  | 'preview_snippet'
  | 'tags'
  | 'uploaded_at'
  | 'updated_at'
>;

interface GrantRow {
  id: string;
  report_id: string;
  grantee_type: string;
  grantee_id: string;
  status: string;
  access_note: string | null;
  granted_at: string | Date;
  expires_at: string | Date | null;
  revoked_at: string | Date | null;
}

function iso(value: string | Date | null | undefined): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function dateOnly(value: string | Date | null | undefined): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function safePreviewSnippet(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > 300 ? `${cleaned.slice(0, 297)}...` : cleaned;
}

export function mapReport(row: ReportMetadataRow) {
  return {
    id: row.id,
    userId: row.user_id,
    reportTitle: row.report_title,
    reportType: row.report_type,
    dateUploaded: dateOnly(row.uploaded_at) ?? new Date().toISOString().slice(0, 10),
    reportDate: row.report_date ? dateOnly(row.report_date) : undefined,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    fileName: row.file_name,
    isEncrypted: true,
    encryptionAlgorithm: 'AES-256-GCM' as const,
    previewSnippet: safePreviewSnippet(row.preview_snippet),
    tags: Array.isArray(row.tags) ? row.tags : [],
  };
}

export function mapGrant(row: GrantRow) {
  const expired = row.status === 'GRANTED' && row.expires_at && new Date(row.expires_at).getTime() < Date.now();
  return {
    id: row.id,
    reportId: row.report_id,
    granteeType: row.grantee_type,
    granteeId: row.grantee_id,
    status: expired ? 'EXPIRED' : row.status,
    accessNote: row.access_note ?? undefined,
    grantedAt: iso(row.granted_at),
    expiresAt: iso(row.expires_at),
    revokedAt: iso(row.revoked_at),
  };
}

export interface ReportFileInput {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface UploadReportInput {
  userId: string;
  file: ReportFileInput;
  reportTitle: string;
  reportType: string;
  reportDate?: string;
  tags?: string[];
  ip?: string;
  fileReference?: string;
  allowWebp?: boolean;
}

const M1_MAX_FILE_BYTES = 5 * 1024 * 1024;
const M1_ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const SCREENING_ALLOWED_MIME = new Set([...M1_ALLOWED_MIME, 'image/webp']);

function sanitizeMetadataText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeReportDate(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest('reportDate must be a valid date in YYYY-MM-DD format.');
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw badRequest('reportDate must be a valid date in YYYY-MM-DD format.');
  }
  return value;
}

function detectFileSignature(buffer: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buffer.length >= 8 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
    return 'image/png';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function validateReportFile(input: UploadReportInput): {
  buffer: Buffer;
  mime: string;
  maxBytes: number;
} {
  const allowed = input.allowWebp ? SCREENING_ALLOWED_MIME : M1_ALLOWED_MIME;
  const mime = String(input.file?.mimetype ?? '').trim().toLowerCase();
  if (!allowed.has(mime)) {
    throw badRequest(
      input.allowWebp
        ? 'Unsupported file type. Allowed: PDF, JPEG, PNG, WebP.'
        : 'Unsupported file type. Allowed: PDF, JPEG, PNG.',
    );
  }
  const buffer = input.file?.buffer;
  if (!buffer || !buffer.length) {
    throw badRequest('Report file is empty or corrupted.');
  }
  const maxBytes = Math.min(config.uploadMaxFileSizeBytes, M1_MAX_FILE_BYTES);
  if (buffer.length > maxBytes) {
    throw badRequest(`File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB.`);
  }
  const detected = detectFileSignature(buffer);
  if (!detected) throw badRequest('Report file content is invalid or corrupted.');
  if (!allowed.has(detected) || detected !== mime) {
    throw badRequest('File content does not match the declared file type.');
  }
  return { buffer, mime, maxBytes };
}

const AI_SCREENING_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
const MAX_AI_SCREENING_IMAGE_BYTES = 5 * 1024 * 1024;

function validateScreeningImage(buffer: Buffer, mimetype: string): void {
  if (!AI_SCREENING_IMAGE_TYPES[mimetype]) {
    throw badRequest('Unsupported image type. Allowed: JPEG, PNG, WebP.');
  }
  if (!buffer.length) throw badRequest('Image file is empty.');
  if (buffer.length > Math.min(config.uploadMaxFileSizeBytes, MAX_AI_SCREENING_IMAGE_BYTES)) {
    throw badRequest('Image exceeds maximum allowed size of 5MB.');
  }
  const detected =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
      ? 'image/jpeg'
      : buffer.length >= 8 &&
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47 &&
          buffer[4] === 0x0d &&
          buffer[5] === 0x0a &&
          buffer[6] === 0x1a &&
          buffer[7] === 0x0a
        ? 'image/png'
        : buffer.length >= 12 &&
            buffer.toString('ascii', 0, 4) === 'RIFF' &&
            buffer.toString('ascii', 8, 12) === 'WEBP'
          ? 'image/webp'
          : null;
  if (!detected) throw badRequest('Image file content is invalid or corrupted.');
  if (detected !== mimetype) throw badRequest('Image content does not match the declared file type.');
}

export async function uploadReport(input: UploadReportInput) {
  if (!input.file) throw badRequest('File is required. Attach multipart field "file".');
  const { buffer, mime } = validateReportFile(input);

  const rawTitle = sanitizeMetadataText(input.reportTitle);
  if (!rawTitle) throw badRequest('reportTitle is required.');
  if (rawTitle.length > 255) throw badRequest('reportTitle must be 255 characters or fewer.');
  const reportTitle = rawTitle;
  const reportType = sanitizeMetadataText(input.reportType);
  if (!reportType) throw badRequest('reportType is required.');
  if (reportType.length > 100) throw badRequest('reportType must be 100 characters or fewer.');
  const reportDate = normalizeReportDate(input.reportDate);

  const cleanedTags: string[] = [];
  for (const rawTag of input.tags ?? []) {
    const tag = sanitizeMetadataText(rawTag);
    if (!tag) continue;
    if (tag.length > 100) throw badRequest('Each tag must be 100 characters or fewer.');
    if (!cleanedTags.includes(tag)) cleanedTags.push(tag);
  }
  if (cleanedTags.length > 20) throw badRequest('A maximum of 20 tags is allowed.');
  if (cleanedTags.length === 0) cleanedTags.push(reportType, 'Uploaded');

  const fileName = sanitizeFileName(input.file.originalname || 'report');

  let encrypted: ReturnType<typeof encryptBuffer>;
  try {
    encrypted = encryptBuffer(buffer);
  } catch {
    throw new AppError(500, 'MEDICAL_STORAGE_FAILED', 'Unable to securely store the medical report.');
  }

  const row = await db.transaction(async (client) => {
    const inserted = await client.query<ReportRow>(
      `INSERT INTO medical_reports
         (user_id, report_title, report_type, report_date, file_name, file_type, file_size_bytes,
          file_reference, encrypted_data, iv, auth_tag, wrapped_data_key, wrapped_key_iv,
          wrapped_key_auth_tag, key_version, encryption_algorithm, preview_snippet, tags)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        input.userId,
        reportTitle,
        reportType,
        reportDate,
        fileName,
        mime,
        buffer.length,
        input.fileReference ?? null,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        encrypted.wrappedKey,
        encrypted.wrappedKeyIv,
        encrypted.wrappedKeyAuthTag,
        encrypted.keyVersion,
        encrypted.algorithm,
        'Secure encrypted document stored with AES-256-GCM authenticated envelope encryption.',
        cleanedTags,
      ],
    );
    const stored = inserted.rows[0];
    if (!stored) {
      throw new AppError(500, 'MEDICAL_STORAGE_FAILED', 'Unable to store the medical report.');
    }
    await client.query(
      `INSERT INTO report_access_logs
         (report_id, grantee_type, grantee_id, actor_user_id, action, ip_address)
       VALUES ($1, 'USER', $2, $2, 'UPLOAD', $3)`,
      [stored.id, input.userId, input.ip ?? null],
    );
    return stored;
  });
  return mapReport(row);
}

export async function saveAiScreeningImage(input: {
  userId: string;
  aiRequestId?: string;
  imageBase64: string;
  mimeType: string;
  fileName?: string;
  reportTitle?: string;
  reportType?: string;
  tags?: string[];
}) {
  const mimeType = input.mimeType.trim().toLowerCase();
  const normalizedBase64 = input.imageBase64.replace(/\s+/g, '');
  if (!normalizedBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalizedBase64) || normalizedBase64.length % 4 !== 0) {
    throw badRequest('imageBase64 is invalid.');
  }
  const buffer = Buffer.from(normalizedBase64, 'base64');
  validateScreeningImage(buffer, mimeType);
  const extension = AI_SCREENING_IMAGE_TYPES[mimeType];
  const fileName = sanitizeFileName(input.fileName || `ai-screening${extension}`);
  const title = (input.reportTitle || `AI Image Screening - ${new Date().toISOString().slice(0, 10)}`).trim().slice(0, 255);
  return uploadReport({
    userId: input.userId,
    file: {
      buffer,
      mimetype: mimeType,
      originalname: fileName,
      size: buffer.length,
    },
    reportTitle: title,
    reportType: (input.reportType || 'AI_IMAGE_SCREENING').trim().slice(0, 100),
    reportDate: new Date().toISOString().slice(0, 10),
    tags: input.tags?.length ? input.tags : ['AI Screening', 'Image Screening'],
    fileReference: input.aiRequestId ? `ai_request:${input.aiRequestId}` : undefined,
    allowWebp: true,
  });
}

export interface ListReportsFilters {
  search?: string;
  reportType?: string;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sortOrder?: string;
  limit?: number;
  offset?: number;
}

const REPORT_SORT_COLUMNS: Record<string, string> = {
  dateuploaded: 'uploaded_at',
  uploadedat: 'uploaded_at',
  uploaddate: 'uploaded_at',
  uploaded: 'uploaded_at',
  date: 'uploaded_at',
  createdat: 'uploaded_at',
  created: 'uploaded_at',
  reportdate: 'report_date',
  dateofreport: 'report_date',
  reporttitle: 'LOWER(report_title)',
  title: 'LOWER(report_title)',
  reportname: 'LOWER(report_title)',
  reporttype: 'LOWER(report_type)',
  type: 'LOWER(report_type)',
  filesizebytes: 'file_size_bytes',
  filesize: 'file_size_bytes',
  size: 'file_size_bytes',
  filename: 'LOWER(file_name)',
  updatedat: 'updated_at',
};

const REPORT_SORT_DESCENDING_COLUMNS = new Set([
  'uploaded_at',
  'report_date',
  'file_size_bytes',
  'updated_at',
]);

function normalizeListDate(raw: string | undefined, label: string): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest(`${label} must be a valid date in YYYY-MM-DD format.`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw badRequest(`${label} must be a valid date in YYYY-MM-DD format.`);
  }
  return value;
}

function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function normalizeSortDirection(raw: string | undefined): 'ASC' | 'DESC' | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim().toLowerCase();
  if (!value) return undefined;
  if (value === 'asc' || value === 'ascending') return 'ASC';
  if (value === 'desc' || value === 'descending') return 'DESC';
  throw badRequest('sortOrder must be asc or desc.');
}

function resolveReportSort(
  sortBy: string | undefined,
  sortOrder: string | undefined,
): { expression: string; direction: 'ASC' | 'DESC' } {
  let rawSort = (sortBy ?? '').trim();
  let rawOrder = sortOrder;
  const suffix = /^(.+?)[:_\s-]+(asc|desc)$/i.exec(rawSort);
  if (suffix) {
    rawSort = suffix[1].trim();
    if (!rawOrder || !rawOrder.trim()) rawOrder = suffix[2];
  }
  const requestedDirection = normalizeSortDirection(rawOrder);
  if (!rawSort) {
    return {
      expression: 'uploaded_at',
      direction: requestedDirection ?? 'DESC',
    };
  }
  const key = rawSort.toLowerCase().replace(/[^a-z0-9]/g, '');
  const expression = REPORT_SORT_COLUMNS[key];
  if (!expression) {
    throw badRequest(
      'sortBy must be one of: dateUploaded, reportDate, reportTitle, reportType, fileSizeBytes, fileName.',
    );
  }
  return {
    expression,
    direction:
      requestedDirection ??
      (REPORT_SORT_DESCENDING_COLUMNS.has(expression) ? 'DESC' : 'ASC'),
  };
}

export async function listReports(userId: string, filters: ListReportsFilters = {}) {
  const params: unknown[] = [userId];
  const clauses = ['user_id = $1'];

  const exactDate = normalizeListDate(filters.date, 'date');
  const dateFrom = normalizeListDate(filters.dateFrom, 'dateFrom') ?? exactDate;
  const dateTo = normalizeListDate(filters.dateTo, 'dateTo') ?? exactDate;
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw badRequest('dateFrom must be on or before dateTo.');
  }

  const reportType = filters.reportType?.trim();
  if (reportType && reportType.toLowerCase() !== 'all') {
    params.push(reportType);
    clauses.push(`LOWER(report_type) = LOWER($${params.length})`);
  }

  const search = filters.search?.trim();
  if (search) {
    params.push(`%${escapeLikePattern(search)}%`);
    const idx = params.length;
    clauses.push(
      `(report_title ILIKE $${idx} OR file_name ILIKE $${idx} OR report_type ILIKE $${idx} OR array_to_string(tags, ' ') ILIKE $${idx})`,
    );
  }

  const effectiveDateSql = `COALESCE(report_date, (uploaded_at AT TIME ZONE 'UTC')::date)`;
  if (dateFrom) {
    params.push(dateFrom);
    clauses.push(`${effectiveDateSql} >= $${params.length}::date`);
  }
  if (dateTo) {
    params.push(dateTo);
    clauses.push(`${effectiveDateSql} <= $${params.length}::date`);
  }

  const whereSql = clauses.join(' AND ');
  const sort = resolveReportSort(filters.sortBy, filters.sortOrder);
  const limit = Math.min(100, Math.max(1, Math.trunc(filters.limit ?? 20)));
  const offset = Math.max(0, Math.trunc(filters.offset ?? 0));

  const countRow = await db.one<{ total: number | string }>(
    `SELECT COUNT(*)::int AS total FROM medical_reports WHERE ${whereSql}`,
    params,
  );
  const total = Number(countRow?.total ?? 0);
  if (total === 0) return { items: [], total };

  const dataParams = [...params, limit, offset];
  const limitIdx = dataParams.length - 1;
  const offsetIdx = dataParams.length;
  const rows = await db.many<ReportMetadataRow>(
    `SELECT id, user_id, report_title, report_type, report_date, file_name, file_type,
            file_size_bytes, preview_snippet, tags, uploaded_at, updated_at
       FROM medical_reports
      WHERE ${whereSql}
      ORDER BY ${sort.expression} ${sort.direction} NULLS LAST, uploaded_at DESC, id DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    dataParams,
  );
  return { items: rows.map(mapReport), total };
}

async function getOwnedReport(reportId: string, userId: string): Promise<ReportRow> {
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportId]);
  if (!row) throw notFound('Medical report not found.');
  if (row.user_id !== userId) throw forbidden('You do not own this medical report.');
  return row;
}

export async function getReportFileForOwner(reportId: string, userId: string, ip?: string) {
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportId]);
  if (!row) throw notFound('Medical report not found.');
  if (row.user_id !== userId) {
    await logAccess(row.id, 'USER', userId, userId, 'DENIED', ip);
    throw forbidden('You do not own this medical report.');
  }
  let buffer: Buffer;
  try {
    buffer = decryptBuffer({
      ciphertext: row.encrypted_data,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
      algorithm: row.encryption_algorithm,
      wrappedKey: row.wrapped_data_key ?? undefined,
      wrappedKeyIv: row.wrapped_key_iv ?? undefined,
      wrappedKeyAuthTag: row.wrapped_key_auth_tag ?? undefined,
    });
  } catch {
    await logAccess(row.id, 'USER', userId, userId, 'DECRYPT_FAILED', ip);
    throw conflict('Report integrity verification failed.');
  }
  await logAccess(row.id, 'USER', userId, userId, 'VIEW', ip);
  return {
    buffer,
    fileName: row.file_name,
    fileType: row.file_type,
    metadata: mapReport(row),
  };
}

export async function resolveProviderProfileId(providerUserId: string, providerRole: string): Promise<string> {
  const role = providerRole.trim().toUpperCase();
  if (role !== 'DOCTOR' && role !== 'NUTRITIONIST') {
    throw forbidden('This endpoint requires a user, doctor or nutritionist identity.');
  }
  const provider = await resolveApprovedProvider(role, providerUserId, 'forbidden');
  return provider.id;
}

export async function getReportFileForProvider(
  reportId: string,
  providerUserId: string,
  providerRole: string,
  ip?: string,
) {
  const role = providerRole.trim().toUpperCase();
  if (!['DOCTOR', 'NUTRITIONIST'].includes(role)) {
    throw forbidden('This endpoint requires a doctor or nutritionist identity.');
  }
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportId]);
  if (!row) throw notFound('Medical report not found.');

  let providerId: string;
  try {
    providerId = await resolveProviderProfileId(providerUserId, role);
  } catch (error) {
    await logAccess(reportId, role, null, providerUserId, 'DENIED', ip);
    throw error;
  }

  const grant = await db.one<GrantRow>(
    `SELECT * FROM report_access_grants
      WHERE report_id = $1 AND grantee_type = $2 AND (grantee_id::text = $3 OR grantee_id::text = $4)
        AND status = 'GRANTED'
      ORDER BY granted_at DESC LIMIT 1`,
    [reportId, role, providerId, providerUserId],
  );
  const status = effectiveGrantStatus(grant ?? undefined);
  if (status !== 'GRANTED') {
    await logAccess(reportId, role, providerId, providerUserId, 'DENIED', ip);
    throw forbidden(
      status === 'EXPIRED'
        ? 'Report access grant has expired.'
        : 'No active consent grant for this report.',
    );
  }

  let buffer: Buffer;
  try {
    buffer = decryptBuffer({
      ciphertext: row.encrypted_data,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
      algorithm: row.encryption_algorithm,
      wrappedKey: row.wrapped_data_key ?? undefined,
      wrappedKeyIv: row.wrapped_key_iv ?? undefined,
      wrappedKeyAuthTag: row.wrapped_key_auth_tag ?? undefined,
    });
  } catch {
    await logAccess(reportId, role, providerId, providerUserId, 'DECRYPT_FAILED', ip);
    throw conflict('Report integrity verification failed.');
  }
  await logAccess(reportId, role, providerId, providerUserId, 'PROVIDER_VIEW', ip);
  return {
    buffer,
    fileName: row.file_name,
    fileType: row.file_type,
    metadata: mapReport(row),
    providerId,
  };
}

export async function deleteReport(reportId: string, userId: string) {
  return db.transaction(async (client) => {
    const result = await client.query<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM medical_reports WHERE id = $1 FOR UPDATE',
      [reportId],
    );
    const row = result.rows[0];
    if (!row) throw notFound('Medical report not found.');
    if (row.user_id !== userId) throw forbidden('You do not own this medical report.');

    await client.query(
      `UPDATE report_access_grants
          SET status = 'REVOKED',
              revoked_at = COALESCE(revoked_at, NOW()),
              updated_at = NOW()
        WHERE report_id = $1 AND status = 'GRANTED'`,
      [reportId],
    );
    const deleted = await client.query(
      'DELETE FROM medical_reports WHERE id = $1 AND user_id = $2 RETURNING id',
      [reportId, userId],
    );
    if (!deleted.rowCount) throw conflict('Medical report deletion failed.');
    return { deleted: true, id: reportId };
  });
}

export async function createGrant(
  reportId: string,
  userId: string,
  input: { granteeType: string; granteeId: string; expiresAt?: string; accessNote?: string },
) {
  await getOwnedReport(reportId, userId);
  const granteeType = normalizeProviderType(input.granteeType, 'granteeType');
  if (typeof input.granteeId !== 'string' || !input.granteeId.trim()) {
    throw badRequest('granteeId is required.');
  }
  const expiresAt = normalizeExpiresAt(input.expiresAt);
  const accessNote = normalizeAccessNote(input.accessNote);
  const provider = await resolveApprovedProvider(granteeType, input.granteeId, 'notFound');

  const grant = await db.transaction(async (client) => {
    const upserted = await client.query<GrantRow>(
      `INSERT INTO report_access_grants
         (report_id, grantee_type, grantee_id, status, access_note, expires_at, granted_at, revoked_at)
       VALUES ($1,$2,$3,'GRANTED',$4,$5,NOW(),NULL)
       ON CONFLICT (report_id, grantee_type, grantee_id) WHERE status = 'GRANTED'
       DO UPDATE SET
         access_note = EXCLUDED.access_note,
         expires_at = EXCLUDED.expires_at,
         granted_at = NOW(),
         revoked_at = NULL,
         updated_at = NOW()
       RETURNING *`,
      [reportId, granteeType, provider.id, accessNote, expiresAt],
    );
    if (!upserted.rows[0]) {
      throw new AppError(500, 'GRANT_FAILED', 'Unable to store the consent grant.');
    }
    return upserted.rows[0];
  });

  const mapped = mapGrant(grant);
  await notify({
    recipientType: granteeType,
    recipientId: provider.userId ?? provider.id,
    type: 'MEDICAL_REPORT_CONSENT_GRANTED',
    title: 'Patient shared a medical report',
    message: 'A patient granted you consent to access a medical report.',
    category: 'HEALTH',
    priority: 'NORMAL',
    metadata: { reportId, grantId: mapped.id, granteeType },
  });
  return mapped;
}

export async function listGrants(reportId: string, userId: string) {
  await getOwnedReport(reportId, userId);
  const rows = await db.many<GrantRow>(
    'SELECT * FROM report_access_grants WHERE report_id = $1 ORDER BY granted_at DESC',
    [reportId],
  );
  return rows.map(mapGrant);
}

export async function updateGrant(
  reportId: string,
  grantId: string,
  userId: string,
  status: string,
) {
  await getOwnedReport(reportId, userId);
  const normalized = String(status ?? '').trim().toUpperCase();
  if (!['REVOKED', 'DENIED', 'EXPIRED'].includes(normalized)) {
    throw badRequest('Grant status can only be updated to REVOKED, DENIED or EXPIRED.');
  }
  const row = await db.one<GrantRow>(
    `UPDATE report_access_grants
        SET status = $1::varchar,
            revoked_at = CASE WHEN $1::text IN ('REVOKED','DENIED','EXPIRED') THEN NOW() ELSE revoked_at END,
            updated_at = NOW()
      WHERE id = $2 AND report_id = $3
      RETURNING *`,
    [normalized, grantId, reportId],
  );
  if (!row) throw notFound('Grant not found.');
  return mapGrant(row);
}

export async function logAccess(
  reportId: string,
  granteeType: string,
  granteeId: string | null,
  actorUserId: string | null,
  action: string,
  ip?: string,
  metadata?: Record<string, unknown>,
) {
  await db.query(
    `INSERT INTO report_access_logs (report_id, grantee_type, grantee_id, actor_user_id, action, ip_address, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [reportId, granteeType, granteeId, actorUserId, action, ip ?? null, metadata ? JSON.stringify(metadata) : null],
  ).catch(() => undefined);
}

function effectiveGrantStatus(grant: GrantRow | undefined): 'GRANTED' | 'DENIED' | 'EXPIRED' {
  if (!grant) return 'DENIED';
  if (grant.status === 'GRANTED' && grant.expires_at && new Date(grant.expires_at).getTime() < Date.now()) {
    return 'EXPIRED';
  }
  if (grant.status === 'GRANTED') return 'GRANTED';
  if (grant.status === 'EXPIRED') return 'EXPIRED';
  return 'DENIED';
}

async function assertProviderCanListPatientReports(
  provider: ProviderIdentity,
  role: ProviderType,
  patientId: string,
): Promise<void> {
  const doctorDeniedClause = `NOT EXISTS (
    SELECT 1 FROM doctor_patients denied
     WHERE denied.doctor_id::text = $1::text
       AND denied.patient_user_id::text = $2::text
       AND denied.authorization_status = 'DENIED'
  )`;
  const relationSql =
    role === 'DOCTOR'
      ? `SELECT 1 AS ok FROM doctor_patients
           WHERE doctor_id::text = $1::text AND patient_user_id::text = $2::text
             AND authorization_status <> 'DENIED'
         UNION ALL
         SELECT 1 AS ok FROM appointments
           WHERE doctor_id::text = $1::text AND user_id::text = $2::text
             AND ${doctorDeniedClause}
         UNION ALL
         SELECT 1 AS ok FROM report_access_grants g
           JOIN medical_reports r ON r.id = g.report_id
          WHERE g.grantee_type = 'DOCTOR'
            AND (g.grantee_id::text = $1::text OR g.grantee_id::text = $3::text)
            AND r.user_id::text = $2::text
            AND ${doctorDeniedClause}`
      : `SELECT 1 AS ok FROM nutritionist_patients
           WHERE nutritionist_id::text = $1::text AND patient_user_id::text = $2::text
             AND access_level <> 'Consent pending'
         UNION ALL
         SELECT 1 AS ok FROM report_access_grants g
           JOIN medical_reports r ON r.id = g.report_id
          WHERE g.grantee_type = 'NUTRITIONIST'
            AND (g.grantee_id::text = $1::text OR g.grantee_id::text = $3::text)
            AND r.user_id::text = $2::text`;
  const row = await db.one(
    `${relationSql} LIMIT 1`,
    [provider.id, patientId, provider.userId ?? provider.id],
  );
  if (!row) throw forbidden("Provider is not authorized to view this patient's reports.");
}

export async function listReportsForProvider(
  patientId: string,
  providerType: string,
  providerId: string,
) {
  const type = normalizeProviderType(providerType);
  const patientKey = assertUuid(patientId, 'patientId');
  const provider = await resolveApprovedProvider(type, providerId, 'forbidden');
  const patient = await db.one<{ id: string }>('SELECT id FROM users WHERE id::text = $1::text LIMIT 1', [patientKey]);
  if (!patient) throw notFound('Patient not found.');
  await assertProviderCanListPatientReports(provider, type, patientKey);

  const rows = await db.many<
    ReportMetadataRow & {
      grant_status: string | null;
      grant_id: string | null;
      access_note: string | null;
      expires_at: string | Date | null;
    }
  >(
    `SELECT r.id, r.user_id, r.report_title, r.report_type, r.report_date, r.file_name,
            r.file_type, r.file_size_bytes, r.preview_snippet, r.tags, r.uploaded_at,
            r.updated_at,
            g.status AS grant_status, g.id AS grant_id, g.access_note, g.expires_at
       FROM medical_reports r
       LEFT JOIN LATERAL (
         SELECT * FROM report_access_grants
          WHERE report_id = r.id AND grantee_type = $2
            AND (grantee_id::text = $3::text OR grantee_id::text = $4::text)
          ORDER BY granted_at DESC LIMIT 1
       ) g ON TRUE
      WHERE r.user_id::text = $1::text
      ORDER BY r.uploaded_at DESC, r.id DESC`,
    [patientKey, type, provider.id, provider.userId ?? provider.id],
  );
  return rows.map((row) => {
    const mapped = mapReport(row);
    const accessStatus = effectiveGrantStatus(
      row.grant_status
        ? {
            id: row.grant_id ?? '',
            report_id: row.id,
            grantee_type: type,
            grantee_id: provider.id,
            status: row.grant_status,
            access_note: row.access_note,
            granted_at: '',
            expires_at: row.expires_at,
            revoked_at: null,
          }
        : undefined,
    );
    return {
      ...mapped,
      patientId: row.user_id,
      fileType: row.file_type,
      accessStatus,
      accessNote: row.access_note ?? undefined,
      previewSnippet: accessStatus === 'GRANTED' ? mapped.previewSnippet : undefined,
    };
  });
}

export async function getReportForProvider(
  reportId: string,
  providerType: string,
  providerId: string,
  ip?: string,
) {
  const type = normalizeProviderType(providerType);
  const reportKey = assertUuid(reportId, 'reportId');
  const provider = await resolveApprovedProvider(type, providerId, 'forbidden');
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportKey]);
  if (!row) throw notFound('Medical report not found.');
  const grant = await db.one<GrantRow>(
    `SELECT * FROM report_access_grants
      WHERE report_id = $1 AND grantee_type = $2
        AND (grantee_id::text = $3::text OR grantee_id::text = $4::text)
        AND status = 'GRANTED'
      ORDER BY granted_at DESC LIMIT 1`,
    [reportKey, type, provider.id, provider.userId ?? provider.id],
  );
  const status = effectiveGrantStatus(grant ?? undefined);
  if (status !== 'GRANTED') {
    await logAccess(reportKey, type, provider.id, provider.userId, 'DENIED', ip);
    throw forbidden(
      status === 'EXPIRED'
        ? 'Report access grant has expired.'
        : 'No active consent grant for this report.',
    );
  }
  let buffer: Buffer;
  try {
    buffer = decryptBuffer({
      ciphertext: row.encrypted_data,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
      algorithm: row.encryption_algorithm,
      wrappedKey: row.wrapped_data_key ?? undefined,
      wrappedKeyIv: row.wrapped_key_iv ?? undefined,
      wrappedKeyAuthTag: row.wrapped_key_auth_tag ?? undefined,
    });
  } catch {
    await logAccess(reportKey, type, provider.id, provider.userId, 'DECRYPT_FAILED', ip);
    throw conflict('Report integrity verification failed.');
  }
  await logAccess(reportKey, type, provider.id, provider.userId, 'PROVIDER_VIEW', ip);
  return {
    buffer,
    fileName: row.file_name,
    fileType: row.file_type,
    metadata: mapReport(row),
    patientId: row.user_id,
    providerId: provider.id,
    providerUserId: provider.userId,
  };
}
