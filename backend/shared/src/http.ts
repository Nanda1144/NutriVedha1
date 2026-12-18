import { Request, Response } from 'express';

export interface Meta {
  requestId?: string;
  timestamp: string;
}

export function metaFor(res: Response, extra?: Record<string, unknown>): Meta & Record<string, unknown> {
  const requestId = String(res.getHeader('x-request-id') ?? '');
  return {
    ...(requestId ? { requestId } : {}),
    timestamp: new Date().toISOString(),
    ...(extra ?? {}),
  };
}

export function sendOk<T>(
  res: Response,
  data: T,
  status = 200,
  extraMeta?: Record<string, unknown>,
): void {
  res.status(status).json({
    success: true,
    data,
    meta: metaFor(res, extraMeta),
  });
}

export function sendCreated<T>(res: Response, data: T, extraMeta?: Record<string, unknown>): void {
  sendOk(res, data, 201, extraMeta);
}

export function sendList<T>(
  res: Response,
  data: T[],
  pagination?: { total?: number; limit?: number; offset?: number },
): void {
  sendOk(res, data, 200, pagination);
}

export function sendNoContent(res: Response): void {
  res.status(200).json({ success: true, data: { deleted: true }, meta: metaFor(res) });
}

/** Admin endpoints must return raw JSON with no envelope. */
export function sendRaw<T>(res: Response, data: T, status = 200): void {
  res.status(status).json(data);
}

export function requestIdMiddleware(req: Request, res: Response, next: () => void): void {
  const incoming = req.header('x-request-id');
  const requestId = incoming && incoming.trim() ? incoming.trim() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  res.setHeader('x-request-id', requestId);
  (req as Request & { requestId?: string }).requestId = requestId;
  next();
}
