import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { badRequest } from '@nutrivedha/shared';
import { config } from '../config/env.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const EXTENSION_BY_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

export interface UploadedDocumentFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface StoredDocument {
  fileName: string;
  reference: string;
  storedName: string;
}

export function sanitizeDocumentFileName(value: unknown): string {
  const base = path.basename(String(value ?? 'document'));
  const sanitized = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 200);
  return sanitized || 'document';
}

function extensionFor(file: UploadedDocumentFile): string {
  const originalExtension = path.extname(file.originalname || '').toLowerCase();
  if (ALLOWED_EXTENSIONS.has(originalExtension)) return originalExtension;
  return EXTENSION_BY_MIME[file.mimetype.toLowerCase()] ?? '';
}

function matchesMagicBytes(mime: string, buffer: Buffer): boolean {
  if (mime === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mime === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === 'image/png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  return false;
}

export async function storePrivateDocument(file: UploadedDocumentFile): Promise<StoredDocument> {
  const mime = String(file.mimetype ?? '').toLowerCase();
  if (!ALLOWED_MIME.has(mime)) {
    throw badRequest('Unsupported file type. Allowed: PDF, JPEG, PNG.');
  }
  if (!file.buffer?.length) {
    throw badRequest('Uploaded document is empty.');
  }
  if (!matchesMagicBytes(mime, file.buffer)) {
    throw badRequest('Uploaded document content does not match its file type.');
  }
  if (Number(file.size) > config.nutritionistDocMaxBytes) {
    throw badRequest(`Document exceeds allowed size of ${config.nutritionistDocMaxMb}MB.`);
  }

  const storedName = `${randomUUID()}${extensionFor(file)}`;
  await mkdir(config.nutritionistDocUploadDir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(config.nutritionistDocUploadDir, storedName), file.buffer, {
    flag: 'wx',
    mode: 0o600,
  });

  return {
    fileName: sanitizeDocumentFileName(file.originalname),
    reference: `private://nutritionist-documents/${storedName}`,
    storedName,
  };
}

export async function removeStoredDocument(storedName: string): Promise<void> {
  try {
    await unlink(path.join(config.nutritionistDocUploadDir, storedName));
  } catch {
    // Best-effort cleanup for a failed database transaction.
  }
}
