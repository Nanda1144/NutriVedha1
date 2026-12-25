import { asyncHandler, sendRaw } from '@nutrivedha/shared';
import { DatabaseCheck } from '../repositories/health.repository.js';
import { getHealth } from '../services/health.service.js';

export const healthController = (checkDatabase: DatabaseCheck) =>
  asyncHandler(async (_req, res) => {
    const report = await getHealth(checkDatabase);
    sendRaw(res, report, report.status === 'ok' ? 200 : 503);
  });
