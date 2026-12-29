// MO1-MO3: service health polling, database monitoring and manual ping.
import { Router } from 'express';
import { asyncHandler, db, logger, notFound, sendRaw } from '@nutrivedha/shared';

export type HealthStatus = 'HEALTHY' | 'DEGRADED' | 'DOWN';

interface Service { serviceId: string; name: string; port: number; url: string }

const SERVICES: [string, number][] = [
  ['gateway', 8080], ['auth', 3001], ['user', 3002], ['ai', 3003], ['medical', 3005], ['telemedicine', 3006],
  ['marketplace', 3007], ['orders', 3008], ['fitness', 3009], ['notification', 3010], ['analytics', 3011],
  ['nutritionist', 3012],
];

/** Fixed list; URLs come only from environment settings, never from a request. */
export function registry(): Service[] {
  return SERVICES.map(([name, port]) => ({
    serviceId: `svc_${name}`,
    name,
    port,
    url: (process.env[name === 'gateway' ? 'GATEWAY_URL' : `${name.toUpperCase()}_SERVICE_URL`]
      || `http://localhost:${port}`).replace(/\/+$/, ''),
  }));
}

const setting = (key: string, fallback: number): number => Number(process.env[key]) || fallback;

export interface CheckResult {
  status: HealthStatus;
  latencyMs: number;
  version: string | null;
  uptimeSeconds: number | null;
  database: string | null;
}

async function probe(url: string): Promise<CheckResult> {
  const started = Date.now();
  const down = (): CheckResult =>
    ({ status: 'DOWN', latencyMs: Date.now() - started, version: null, uptimeSeconds: null, database: null });
  try {
    const res = await fetch(`${url}/health`, {
      signal: AbortSignal.timeout(setting('MONITOR_TIMEOUT_MS', 3000)),
      redirect: 'error',
    });
    const body = (await res.json()) as Record<string, unknown>;
    const reported = String(body.status ?? '').toUpperCase();
    // Services report "ok" (guide) or "UP" (current code).
    if (!res.ok || !['OK', 'UP', 'HEALTHY', 'DEGRADED'].includes(reported)) return down();
    const latencyMs = Date.now() - started;
    const database = typeof (body.db ?? body.database) === 'string' ? String(body.db ?? body.database) : null;
    const degraded = reported === 'DEGRADED' || database?.toUpperCase() === 'DOWN'
      || latencyMs > setting('MONITOR_SLOW_MS', 1000);
    return {
      status: degraded ? 'DEGRADED' : 'HEALTHY',
      latencyMs,
      version: typeof body.version === 'string' ? body.version.slice(0, 30) : null,
      uptimeSeconds: Number.isFinite(body.uptimeSeconds) ? Number(body.uptimeSeconds) : null,
      database: database?.slice(0, 10) ?? null,
    };
  } catch {
    return down();
  }
}

/** A service is marked DOWN only after two failed attempts. */
export async function checkHealth(url: string): Promise<CheckResult> {
  const first = await probe(url);
  return first.status === 'DOWN' ? probe(url) : first;
}

async function checkAndSave(service: Service): Promise<CheckResult> {
  const result = await checkHealth(service.url);
  await db.query(
    `INSERT INTO service_health_checks (service_id, status, response_time_ms, version, uptime_seconds, database_status)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [service.serviceId, result.status, result.latencyMs, result.version, result.uptimeSeconds, result.database],
  );
  return result;
}

export async function pollServices(): Promise<void> {
  await Promise.all(registry().map(checkAndSave));
  await db.query(`DELETE FROM service_health_checks WHERE checked_at < NOW() - $1::int * INTERVAL '1 day'`,
    [setting('MONITOR_RETENTION_DAYS', 7)]);
}

export function startPolling(): void {
  const run = () => void pollServices().catch((error: Error) =>
    logger.error('health polling failed', { error: error.message }));
  run();
  setInterval(run, 30_000).unref();
}

const latestChecks = () => db.many(
  `SELECT DISTINCT ON (service_id) service_id, status, response_time_ms, version, uptime_seconds, checked_at
   FROM service_health_checks WHERE checked_at > NOW() - INTERVAL '90 seconds'
   ORDER BY service_id, checked_at DESC`,
);

export async function serviceStatuses() {
  let latest: any[] = await latestChecks();
  const missing = registry().filter((s) => !latest.some((row) => row.service_id === s.serviceId));
  if (missing.length) {
    await Promise.all(missing.map(checkAndSave));
    latest = await latestChecks();
  }
  const history: any[] = await db.many(
    `SELECT service_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'DOWN')::int AS down
     FROM service_health_checks GROUP BY service_id`,
  );
  return registry().map(({ serviceId, name, port }) => {
    const row = latest.find((item) => item.service_id === serviceId);
    const past = history.find((item) => item.service_id === serviceId);
    const errorRatePct = past?.total ? Math.round((past.down / past.total) * 1000) / 10 : 0;
    const checked = row ? new Date(row.checked_at).toISOString() : '';
    return {
      serviceId,
      name,
      port,
      status: (row?.status ?? 'DOWN') as HealthStatus,
      latencyMs: row?.response_time_ms ?? 0,
      uptimePct: past?.total ? Math.round((100 - errorRatePct) * 10) / 10 : 0,
      version: row?.version ?? 'unknown',
      uptimeSeconds: row?.uptime_seconds == null ? null : Number(row.uptime_seconds),
      lastPing: checked,
      lastChecked: checked,
      errorRatePct,
      dependencies: ['gateway', 'ai'].includes(name) ? [] : ['postgresql'],
    };
  });
}

/** Figures for the dashboard, from recent checks only. */
export async function healthSummary() {
  const latest: any[] = await latestChecks();
  const total = registry().length;
  if (!latest.length) return null;
  return {
    systemHealthScore: Math.round((latest.filter((r) => r.status === 'HEALTHY').length / total) * 100),
    activeServicesCount: latest.filter((r) => r.status !== 'DOWN').length,
    totalServicesCount: total,
  };
}

export function connectionStatus(used: number, max: number): 'HEALTHY' | 'WARNING' | 'CRITICAL' {
  const usage = max ? used / max : 1;
  return usage >= 0.9 ? 'CRITICAL' : usage >= 0.75 ? 'WARNING' : 'HEALTHY';
}

export async function databaseMetrics() {
  const limitMb = setting('DB_STORAGE_LIMIT_MB', 0);
  try {
    const started = Date.now();
    await db.query('SELECT 1');
    const latencyMs = Date.now() - started;
    const row: any = await db.one(
      `SELECT
         COUNT(*) FILTER (WHERE state = 'active')::int AS active,
         COUNT(*) FILTER (WHERE state = 'idle')::int AS idle,
         COUNT(*)::int AS used,
         current_setting('max_connections')::int AS max,
         (pg_database_size(current_database()) / 1048576.0)::float AS size_mb,
         (SELECT COALESCE(blks_hit * 100.0 / NULLIF(blks_hit + blks_read, 0), 0)::float
            FROM pg_stat_database WHERE datname = current_database()) AS hit
       FROM pg_stat_activity WHERE backend_type = 'client backend'`,
    );
    // Only a count of slow statements; query text is never returned.
    let slowQueries: number | null = null;
    try {
      const slow: any = await db.one(`SELECT COUNT(*)::int AS count FROM pg_stat_statements WHERE mean_exec_time > 1000`);
      slowQueries = slow.count;
    } catch {
      slowQueries = null; // extension not installed or not permitted
    }
    return {
      connectionsActive: row.active,
      connectionsIdle: row.idle,
      connectionsMax: row.max,
      connectionUsagePct: Math.round((row.used / row.max) * 1000) / 10,
      latencyMs,
      storageUsedMb: Math.round(row.size_mb * 10) / 10,
      storageTotalMb: limitMb,
      activeQueries: Math.max(0, row.active - 1), // excludes this monitoring query
      cacheHitRatio: Math.round(row.hit * 10) / 10,
      slowQueries,
      status: connectionStatus(row.used, row.max),
      notAvailable: [...(limitMb ? [] : ['storageTotalMb']), ...(slowQueries === null ? ['slowQueries'] : [])],
    };
  } catch (error) {
    logger.error('database monitoring failed', { error: (error as Error).message });
    return {
      connectionsActive: 0, connectionsIdle: 0, connectionsMax: 0, connectionUsagePct: 0, latencyMs: 0,
      storageUsedMb: 0, storageTotalMb: limitMb, activeQueries: 0, cacheHitRatio: 0, slowQueries: null,
      status: 'CRITICAL' as const, notAvailable: ['all'],
    };
  }
}

/** Mounted inside the admin router, which already requires an admin. */
export function createMonitoringRouter(): Router {
  const router = Router();
  router.get('/monitoring/services', asyncHandler(async (_req, res) => sendRaw(res, await serviceStatuses())));
  router.get('/monitoring/database', asyncHandler(async (_req, res) => sendRaw(res, await databaseMetrics())));
  router.post('/monitoring/ping/:serviceId', asyncHandler(async (req, res) => {
    const service = registry().find((s) => s.serviceId === req.params.serviceId || s.name === req.params.serviceId);
    if (!service) throw notFound('Unknown service.');
    const result = await checkAndSave(service);
    sendRaw(res, { success: result.status !== 'DOWN', latencyMs: result.latencyMs, status: result.status });
  }));
  return router;
}
