import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import { decryptBuffer, encryptBuffer, sanitizeFileName } from '../utils/crypto.js';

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
  key_version: number;
  encryption_algorithm: string;
  preview_snippet: string | null;
  tags: string[];
  uploaded_at: string | Date;
  updated_at: string | Date;
}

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

export function mapReport(row: ReportRow) {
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
    previewSnippet: row.preview_snippet ?? undefined,
    tags: row.tags ?? [],
    uploadedAt: iso(row.uploaded_at),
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

export interface UploadReportInput {
  userId: string;
  file: Express.Multer.File;
  reportTitle: string;
  reportType: string;
  reportDate?: string;
  tags?: string[];
  ip?: string;
}

export async function uploadReport(input: UploadReportInput) {
  if (!input.file || !input.file.buffer?.length) throw badRequest('Report file is required.');
  if (input.file.size > Number(process.env.UPLOAD_MAX_FILE_SIZE_MB ?? 5) * 1024 * 1024) {
    throw badRequest('File exceeds maximum allowed size of 5MB.');
  }
  const reportTitle = input.reportTitle?.trim();
  if (!reportTitle || reportTitle.length > 255) throw badRequest('reportTitle is required.');
  const reportType = input.reportType?.trim();
  if (!reportType) throw badRequest('reportType is required.');

  const encrypted = encryptBuffer(input.file.buffer);
  const fileName = sanitizeFileName(input.file.originalname || 'report');
  const tags = (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean);
  if (tags.length === 0) tags.push(reportType, 'Uploaded');

  const row = await db.one<ReportRow>(
    `INSERT INTO medical_reports
       (user_id, report_title, report_type, report_date, file_name, file_type, file_size_bytes,
        encrypted_data, iv, auth_tag, key_version, encryption_algorithm, preview_snippet, tags)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'AES-256-GCM',$12,$13)
     RETURNING *`,
    [
      input.userId,
      reportTitle,
      reportType,
      input.reportDate || null,
      fileName,
      input.file.mimetype,
      input.file.size,
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.authTag,
      encrypted.keyVersion,
      'Secure encrypted document stored with AES-256-GCM authenticated encryption.',
      tags,
    ],
  );
  if (!row) throw badRequest('Unable to store report.');
  await logAccess(row.id, 'USER', input.userId, input.userId, 'UPLOAD', input.ip);
  return mapReport(row);
}

export async function listReports(userId: string, filters: { search?: string; reportType?: string } = {}) {
  const params: unknown[] = [userId];
  const clauses = ['user_id = $1'];
  if (filters.reportType && filters.reportType !== 'All') {
    params.push(filters.reportType);
    clauses.push(`report_type = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search.trim()}%`);
    clauses.push(`(report_title ILIKE $${params.length} OR file_name ILIKE $${params.length})`);
  }
  const rows = await db.many<ReportRow>(
    `SELECT * FROM medical_reports WHERE ${clauses.join(' AND ')} ORDER BY uploaded_at DESC`,
    params,
  );
  return rows.map(mapReport);
}

async function getOwnedReport(reportId: string, userId: string): Promise<ReportRow> {
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportId]);
  if (!row) throw notFound('Medical report not found.');
  if (row.user_id !== userId) throw forbidden('You do not own this medical report.');
  return row;
}

export async function getReportFileForOwner(reportId: string, userId: string, ip?: string) {
  const row = await getOwnedReport(reportId, userId);
  let buffer: Buffer;
  try {
    buffer = decryptBuffer({
      ciphertext: row.encrypted_data,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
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

export async function deleteReport(reportId: string, userId: string) {
  await getOwnedReport(reportId, userId);
  await db.query('DELETE FROM medical_reports WHERE id = $1 AND user_id = $2', [reportId, userId]);
  return { deleted: true, id: reportId };
}

export async function createGrant(
  reportId: string,
  userId: string,
  input: { granteeType: string; granteeId: string; expiresAt?: string; accessNote?: string },
) {
  await getOwnedReport(reportId, userId);
  const granteeType = input.granteeType.toUpperCase();
  if (!['DOCTOR', 'NUTRITIONIST'].includes(granteeType)) {
    throw badRequest('granteeType must be DOCTOR or NUTRITIONIST.');
  }
  if (!input.granteeId) throw badRequest('granteeId is required.');

  // Validate the grantee provider exists.
  const providerTable = granteeType === 'DOCTOR' ? 'doctor_profiles' : 'nutritionist_profiles';
  const provider = await db.one(`SELECT id FROM ${providerTable} WHERE id = $1`, [input.granteeId]);
  if (!provider) throw notFound('Provider not found.');

  const result = await db.transaction(async (client) => {
    await client.query(
      `UPDATE report_access_grants
         SET status = 'REVOKED', revoked_at = NOW()
       WHERE report_id = $1 AND grantee_type = $2 AND grantee_id = $3 AND status = 'GRANTED'`,
      [reportId, granteeType, input.granteeId],
    );
    const inserted = await client.query<GrantRow>(
      `INSERT INTO report_access_grants
         (report_id, grantee_type, grantee_id, status, access_note, expires_at)
       VALUES ($1,$2,$3,'GRANTED',$4,$5)
       RETURNING *`,
      [reportId, granteeType, input.granteeId, input.accessNote ?? null, input.expiresAt ?? null],
    );
    return inserted.rows[0];
  });
  return mapGrant(result);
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
  const normalized = status.toUpperCase();
  if (!['REVOKED', 'DENIED', 'EXPIRED'].includes(normalized)) {
    throw badRequest('Grant status can only be updated to REVOKED, DENIED or EXPIRED.');
  }
  const row = await db.one<GrantRow>(
    `UPDATE report_access_grants
       SET status = $1::varchar,
           revoked_at = CASE WHEN $1::text IN ('REVOKED','DENIED','EXPIRED') THEN NOW() ELSE revoked_at END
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

export async function listReportsForProvider(patientId: string, providerType: string, providerId: string) {
  const type = providerType.toUpperCase();
  const rows = await db.many<ReportRow & { grant_status: string | null; grant_id: string | null; access_note: string | null; expires_at: string | Date | null }>(
    `SELECT r.*, g.status AS grant_status, g.id AS grant_id, g.access_note, g.expires_at
       FROM medical_reports r
       LEFT JOIN LATERAL (
         SELECT * FROM report_access_grants
          WHERE report_id = r.id AND grantee_type = $2 AND grantee_id = $3
          ORDER BY granted_at DESC LIMIT 1
       ) g ON TRUE
      WHERE r.user_id = $1
      ORDER BY r.uploaded_at DESC`,
    [patientId, type, providerId],
  );
  return rows.map((row) => {
    const accessStatus = effectiveGrantStatus(
      row.grant_status
        ? {
            id: row.grant_id ?? '',
            report_id: row.id,
            grantee_type: type,
            grantee_id: providerId,
            status: row.grant_status,
            access_note: row.access_note,
            granted_at: '',
            expires_at: row.expires_at,
            revoked_at: null,
          }
        : undefined,
    );
    return {
      ...mapReport(row),
      patientId: row.user_id,
      accessStatus,
      accessNote: row.access_note ?? undefined,
      previewSnippet: accessStatus === 'GRANTED' ? row.preview_snippet ?? undefined : undefined,
    };
  });
}

export async function getReportForProvider(
  reportId: string,
  providerType: string,
  providerId: string,
  ip?: string,
) {
  const type = providerType.toUpperCase();
  const row = await db.one<ReportRow>('SELECT * FROM medical_reports WHERE id = $1', [reportId]);
  if (!row) throw notFound('Medical report not found.');
  const grant = await db.one<GrantRow>(
    `SELECT * FROM report_access_grants
      WHERE report_id = $1 AND grantee_type = $2 AND grantee_id = $3 AND status = 'GRANTED'
      ORDER BY granted_at DESC LIMIT 1`,
    [reportId, type, providerId],
  );
  const status = effectiveGrantStatus(grant ?? undefined);
  if (status !== 'GRANTED') {
    await logAccess(reportId, type, providerId, null, 'DENIED', ip);
    throw forbidden(status === 'EXPIRED' ? 'Report access grant has expired.' : 'No active consent grant for this report.');
  }
  let buffer: Buffer;
  try {
    buffer = decryptBuffer({
      ciphertext: row.encrypted_data,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
    });
  } catch {
    await logAccess(reportId, type, providerId, null, 'DECRYPT_FAILED', ip);
    throw conflict('Report integrity verification failed.');
  }
  await logAccess(reportId, type, providerId, row.user_id, 'PROVIDER_VIEW', ip);
  return {
    ...mapReport(row),
    patientId: row.user_id,
    accessStatus: status,
    contentBase64: buffer.toString('base64'),
    content: buffer.length <= 200_000 ? buffer.toString('utf8') : undefined,
  };
}
