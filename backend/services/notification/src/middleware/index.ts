import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { logger, parseOrThrow, requireInternal } from '@nutrivedha/shared';

export { requireInternal };

/** Validates and replaces req.body using a Zod schema. */
export const validateBody =
  <T>(schema: z.ZodType<T>) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    req.body = parseOrThrow(schema, req.body);
    next();
  };

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    logger.info('request', {
      requestId: res.getHeader('x-request-id'),
      method: req.method,
      path: req.path,
      status: res.statusCode,
    });
  });
  next();
}
