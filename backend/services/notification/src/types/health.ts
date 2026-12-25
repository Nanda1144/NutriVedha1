export interface HealthReport {
  status: 'ok' | 'down';
  service: string;
  version: string;
  uptimeSeconds: number;
  database: 'up' | 'down';
}
