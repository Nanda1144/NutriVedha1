import { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'VALIDATION_FAILED', message, details);
export const unauthorized = (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have access to this resource') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Resource not found') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details);
export const unprocessable = (message: string, details?: unknown) => new AppError(422, 'UNPROCESSABLE_ENTITY', message, details);

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorMiddleware(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) {
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({
      success: false,
      error: { code: err.code, message: err.message, details: err.details },
      message: err.message,
      code: err.code,
    });
    return;
  }

  const error = err as { code?: string; message?: string; status?: number };
  if (error?.code === '23505') {
    res.status(409).json({
      success: false,
      error: { code: 'CONFLICT', message: 'A record with these details already exists.' },
      message: 'A record with these details already exists.',
      code: 'CONFLICT',
    });
    return;
  }
  if (error?.code === '23503') {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_REFERENCE', message: 'Referenced record does not exist.' },
      message: 'Referenced record does not exist.',
      code: 'INVALID_REFERENCE',
    });
    return;
  }
  if (error?.code === '22P02') {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_IDENTIFIER', message: 'Invalid identifier format.' },
      message: 'Invalid identifier format.',
      code: 'INVALID_IDENTIFIER',
    });
    return;
  }

  // Errors raised while reading the request body are the caller's mistake.
  const bodyError = (err as { type?: string })?.type;
  if (bodyError === 'entity.parse.failed' || bodyError === 'entity.too.large') {
    const status = bodyError === 'entity.too.large' ? 413 : 400;
    const message = status === 413 ? 'Request body is too large.' : 'Request body is not valid JSON.';
    res.status(status).json({
      success: false,
      error: { code: 'VALIDATION_FAILED', message },
      message,
      code: 'VALIDATION_FAILED',
    });
    return;
  }

  // eslint-disable-next-line no-console
  console.error(JSON.stringify({
    level: 'error',
    msg: 'unhandled error',
    requestId: res.getHeader('x-request-id'),
    path: req.originalUrl,
    method: req.method,
    error: error?.message,
  }));

  res.status(error?.status && error.status >= 400 && error.status < 600 ? error.status : 500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' },
    message: 'Internal server error.',
    code: 'INTERNAL_ERROR',
  });
}

export function notFoundMiddleware(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found.` },
    message: `Route ${req.method} ${req.originalUrl} not found.`,
    code: 'NOT_FOUND',
  });
}
