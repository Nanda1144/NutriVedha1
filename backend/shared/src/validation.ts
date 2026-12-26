import { z } from 'zod';
import { badRequest } from './errors.js';

export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest('Request validation failed.', result.error.flatten());
  }
  return result.data;
}

export function parsePagination(query: Record<string, unknown>, defaults = { page: 1, limit: 20, maxLimit: 100 }) {
  const page = Math.max(1, Number(query.page ?? defaults.page) || defaults.page);
  const rawLimit = Number(query.limit ?? query.pageSize ?? defaults.limit) || defaults.limit;
  const limit = Math.min(defaults.maxLimit, Math.max(1, rawLimit));
  return { page, limit, offset: (page - 1) * limit };
}

export function parsePaginationMeta(total: number, page: number, limit: number) {
  return {
    total,
    page,
    pageSize: limit,
    limit,
    offset: (page - 1) * limit,
  };
}

export function zDateString() {
  return z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Expected YYYY-MM-DD date').transform((value) => value.slice(0, 10));
}

export function toNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function toInt(value: unknown, fallback = 0): number {
  return Math.trunc(toNumber(value, fallback));
}

export function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

export function csv(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

export function optionalDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return value.trim();
}
