import { DatabaseCheck } from '../repositories/health.repository.js';
import { HealthReport } from '../types/health.js';

export async function getHealth(checkDatabase: DatabaseCheck): Promise<HealthReport> {
  const up = await checkDatabase();
  return {
    status: up ? 'ok' : 'down',
    service: 'notification',
    version: '1.0.0',
    uptimeSeconds: Math.floor(process.uptime()),
    database: up ? 'up' : 'down',
  };
}
