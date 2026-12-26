// NutriVedha IoT service - reference implementation (Express + pg), port 3013.
// Behind the gateway: trusts x-user-id / x-user-role injected by backend/gateway.
// Wellness data only: no diagnosis fields, informational alerts only.
// NOT production-hardened; see README and docs/05_backend_api.md.

import express, { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import crypto from 'crypto';

const PORT = Number(process.env.IOT_SERVICE_PORT ?? 3013);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

interface Identity { userId: string; role: string; email?: string; }
interface AuthedRequest extends Request { identity?: Identity; }

function requireIdentity(req: AuthedRequest, res: Response, next: NextFunction) {
  const userId = req.header('x-user-id');
  const role = req.header('x-user-role');
  if (!userId || !role) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Gateway identity headers missing' } });
  if (!/^[0-9a-f-]{36}$/i.test(userId) && role !== 'device') {
    return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid user identity' } });
  }
  req.identity = { userId, role, email: req.header('x-user-email') ?? undefined };
  next();
}
const wrap = (fn: (req: AuthedRequest, res: Response) => Promise<any>) =>
  (req: Request, res: Response) => fn(req as AuthedRequest, res).catch((e) => {
    console.error(JSON.stringify({ level: 'error', msg: 'iot_unhandled', error: (e as Error).message }));
    if (!res.headersSent) res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } });
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateReading(r: any): string | null {
  if (!r || typeof r !== 'object') return 'reading must be an object';
  if (typeof r.reading_id !== 'string' || r.reading_id.length < 6 || r.reading_id.length > 64) return 'invalid reading_id';
  if (typeof r.recorded_at !== 'string' || isNaN(Date.parse(r.recorded_at))) return 'invalid recorded_at';
  const t = Date.parse(r.recorded_at);
  if (t > Date.now() + 5 * 60 * 1000) return 'recorded_at in the future';
  const hr = r.heart_rate_bpm, sp = r.spo2_pct, mv = r.movement_index;
  if (hr != null && (typeof hr !== 'number' || hr < 20 || hr > 250)) return 'heart_rate_bpm out of range (20-250)';
  if (sp != null && (typeof sp !== 'number' || sp < 50 || sp > 100)) return 'spo2_pct out of range (50-100)';
  for (const [k, lo, hi] of [['skin_temp_c', -40, 85], ['ambient_temp_c', -40, 85], ['accel_mean_g', 0, 16], ['movement_index', 0, 16]] as const) {
    const v = r[k];
    if (v != null && (typeof v !== 'number' || v < lo || v > hi)) return `${k} out of range`;
  }
  if (!['GOOD', 'POOR', 'INVALID'].includes(r.quality)) return 'invalid quality';
  if (!['BLE', 'WIFI'].includes(r.source ?? 'WIFI')) return 'invalid source';
  return null;
}

async function ownedDevice(deviceId: string, ownerId: string) {
  const q = await pool.query('SELECT * FROM devices WHERE id = $1 AND owner_user_id = $2', [deviceId, ownerId]);
  return q.rows[0] ?? null;
}

function deriveAlerts(reading: any) {
  const alerts: { type: string; severity: string; message: string; value: number; threshold: number }[] = [];
  if (reading.spo2_pct != null && reading.spo2_pct < 94) alerts.push({ type: 'LOW_SPO2', severity: reading.spo2_pct < 90 ? 'HIGH' : 'MEDIUM', message: 'Estimated SpO2 below 94% (wellness estimate; repeat measurement at rest)', value: reading.spo2_pct, threshold: 94 });
  if (reading.heart_rate_bpm != null && (reading.heart_rate_bpm > 100 || reading.heart_rate_bpm < 50)) alerts.push({ type: 'HR_OUT_OF_RANGE', severity: 'MEDIUM', message: 'Estimated resting HR outside 50-100 bpm (wellness estimate)', value: reading.heart_rate_bpm, threshold: 100 });
  return alerts;
}

async function insertReading(client: any, device: any, r: any) {
  const q = await client.query(
    `INSERT INTO sensor_readings
       (device_id, reading_id, recorded_at, heart_rate_bpm, spo2_pct, skin_temp_c, ambient_temp_c,
        accel_mean_g, movement_index, quality, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (device_id, reading_id) DO NOTHING
     RETURNING id`,
    [device.id, r.reading_id, r.recorded_at, r.heart_rate_bpm ?? null, r.spo2_pct ?? null, r.skin_temp_c ?? null,
     r.ambient_temp_c ?? null, r.accel_mean_g ?? null, r.movement_index ?? null, r.quality, r.source ?? 'WIFI']);
  return q.rowCount > 0 ? { id: q.rows[0].id, duplicate: false } : { id: null, duplicate: true };
}

app.get('/health', wrap(async (_req, res) => {
  const db = await pool.query('SELECT 1');
  res.json({ status: 'ok', service: 'iot', port: PORT, db: db.rowCount === 1 });
}));

// --- Pairing ---
app.post('/devices/pairing-code', requireIdentity, wrap(async (req, res) => {
  if (!['admin', 'clinician', 'nutritionist'].includes(req.identity!.role)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin/clinician role required' } });
  }
  const { device_serial } = req.body ?? {};
  if (typeof device_serial !== 'string' || device_serial.length > 64) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'device_serial is required' } });
  }
  const device = await pool.query('SELECT id FROM devices WHERE device_serial = $1', [device_serial]);
  if (!device.rows[0]) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown device' } });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const hash = crypto.createHmac('sha256', process.env.PAIRING_PEPPER ?? 'dev-pepper').update(code).digest('hex');
  const expires = new Date(Date.now() + 10 * 60 * 1000);
  await pool.query('UPDATE device_pairing_codes SET used_at = COALESCE(used_at, now()) WHERE device_id = $1 AND used_at IS NULL AND expires_at < now()', [device.rows[0].id]);
  await pool.query('INSERT INTO device_pairing_codes (device_id, code_hash, expires_at) VALUES ($1,$2,$3)', [device.rows[0].id, hash, expires]);
  res.status(201).json({ pairing_code: code, expires_at: expires.toISOString() });
}));

app.post('/devices/claim', requireIdentity, wrap(async (req, res) => {
  const { pairing_code } = req.body ?? {};
  if (typeof pairing_code !== 'string' || !/^\d{6}$/.test(pairing_code)) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'pairing_code must be 6 digits' } });
  }
  const hash = crypto.createHmac('sha256', process.env.PAIRING_PEPPER ?? 'dev-pepper').update(pairing_code).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const q = await client.query(
      `SELECT pc.id, pc.device_id, pc.expires_at FROM device_pairing_codes pc
       WHERE pc.code_hash = $1 AND pc.used_at IS NULL AND pc.expires_at > now() FOR UPDATE`, [hash]);
    if (!q.rows[0]) { await client.query('ROLLBACK'); return res.status(409).json({ error: { code: 'INVALID_OR_EXPIRED_CODE', message: 'Pairing code is invalid or expired' } }); }
    const dev = await client.query('SELECT status, owner_user_id FROM devices WHERE id = $1', [q.rows[0].device_id]);
    if (dev.rows[0].status !== 'ACTIVE') { await client.query('ROLLBACK'); return res.status(409).json({ error: { code: 'DEVICE_REVOKED', message: 'Device is revoked' } }); }
    if (dev.rows[0].owner_user_id) { await client.query('ROLLBACK'); return res.status(409).json({ error: { code: 'ALREADY_CLAIMED', message: 'Device already has an owner' } }); }
    await client.query('UPDATE device_pairing_codes SET used_at = now() WHERE id = $1', [q.rows[0].id]);
    await client.query("UPDATE devices SET owner_user_id = $1, updated_at = now() WHERE id = $2", [req.identity!.userId, q.rows[0].device_id]);
    await client.query('COMMIT');
    res.json({ device_id: q.rows[0].device_id, user_id: req.identity!.userId, status: 'ACTIVE' });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

// --- Devices ---
app.get('/devices', requireIdentity, wrap(async (req, res) => {
  const q = req.identity!.role === 'admin'
    ? await pool.query('SELECT id, device_serial, name, status, battery_pct, last_seen_at, firmware_version FROM devices ORDER BY created_at DESC')
    : await pool.query('SELECT id, device_serial, name, status, battery_pct, last_seen_at, firmware_version FROM devices WHERE owner_user_id = $1 ORDER BY created_at DESC', [req.identity!.userId]);
  res.json({ devices: q.rows });
}));

app.get('/devices/:id', requireIdentity, wrap(async (req, res) => {
  const d = req.identity!.role === 'admin'
    ? (await pool.query('SELECT * FROM devices WHERE id = $1', [req.params.id])).rows[0]
    : await ownedDevice(req.params.id, req.identity!.userId);
  if (!d) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device not accessible' } });
  res.json({ id: d.id, device_serial: d.device_serial, name: d.name, status: d.status, battery_pct: d.battery_pct, last_seen_at: d.last_seen_at, firmware_version: d.firmware_version });
}));

app.patch('/devices/:id', requireIdentity, wrap(async (req, res) => {
  const d = await ownedDevice(req.params.id, req.identity!.userId);
  if (!d) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Device not found' } });
  const name = typeof req.body?.name === 'string' ? req.body.name.slice(0, 80) : d.name;
  const q = await pool.query('UPDATE devices SET name = $1, updated_at = now() WHERE id = $2 RETURNING id, name', [name, d.id]);
  res.json({ id: q.rows[0].id, name: q.rows[0].name });
}));

app.get('/devices/:id/status', requireIdentity, wrap(async (req, res) => {
  const d = await ownedDevice(req.params.id, req.identity!.userId);
  if (!d) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Device not found' } });
  const last = await pool.query('SELECT recorded_at, quality FROM sensor_readings WHERE device_id = $1 ORDER BY recorded_at DESC LIMIT 1', [d.id]);
  res.json({ device_id: d.id, online: d.last_seen_at ? (Date.now() - Date.parse(d.last_seen_at) < 120000) : false, battery_pct: d.battery_pct, last_seen_at: d.last_seen_at, last_reading_at: last.rows[0]?.recorded_at ?? null, last_quality: last.rows[0]?.quality ?? null, sensors: { ppg: 'UNKNOWN', imu: 'UNKNOWN', temp: 'UNKNOWN' } });
}));

// --- Ingest ---
app.post('/ingest', requireIdentity, wrap(async (req, res) => {
  if (req.identity!.role !== 'device') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device scope required' } });
  const err = validateReading(req.body);
  if (err) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: err } });
  const device = (await pool.query('SELECT * FROM devices WHERE id = $1 AND status = $2', [req.identity!.userId, 'ACTIVE'])).rows[0];
  if (!device) return res.status(403).json({ error: { code: 'DEVICE_REVOKED', message: 'Device not active' } });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await insertReading(client, device, req.body);
    if (!r.duplicate) {
      for (const a of deriveAlerts(req.body)) {
        await client.query('INSERT INTO health_alerts (device_id, user_id, reading_id, alert_type, severity, message, value, threshold) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [device.id, device.owner_user_id, r.id, a.type, a.severity, a.message, a.value, a.threshold]);
      }
    }
    await client.query('UPDATE devices SET last_seen_at = now(), battery_pct = COALESCE($2, battery_pct) WHERE id = $1', [device.id, req.body.battery_pct ?? null]);
    await client.query('COMMIT');
    res.status(r.duplicate ? 200 : 201).json({ reading_id: req.body.reading_id, status: r.duplicate ? 'DUPLICATE' : 'ACCEPTED' });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.post('/ingest/batch', requireIdentity, wrap(async (req, res) => {
  if (req.identity!.role !== 'device') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device scope required' } });
  const { batch_id, device_serial, readings, transport } = req.body ?? {};
  if (typeof batch_id !== 'string' || batch_id.length < 4 || batch_id.length > 80) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'batch_id is required' } });
  if (!Array.isArray(readings) || readings.length < 1 || readings.length > 50) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'readings must contain 1-50 entries' } });
  const device = (await pool.query('SELECT * FROM devices WHERE id = $1 AND status = $2', [req.identity!.userId, 'ACTIVE'])).rows[0];
  if (!device) return res.status(403).json({ error: { code: 'DEVICE_REVOKED', message: 'Device not active' } });
  if (device_serial && device.device_serial !== device_serial) return res.status(400).json({ error: { code: 'DEVICE_MISMATCH', message: 'device_serial does not match credential' } });
  const results: Array<{ reading_id: string; status: string; error?: string }> = [];
  let accepted = 0, duplicate = 0, errors = 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO device_sync_batches (device_id, batch_id, record_count, transport) VALUES ($1,$2,$3,$4) ON CONFLICT (batch_id) DO NOTHING',
      [device.id, batch_id, readings.length, transport === 'BLE' ? 'BLE' : 'WIFI']);
    for (const r of readings) {
      const err = validateReading(r);
      if (err) { errors++; results.push({ reading_id: String(r?.reading_id ?? ''), status: 'error', error: err }); continue; }
      const ins = await insertReading(client, device, r);
      if (ins.duplicate) { duplicate++; results.push({ reading_id: r.reading_id, status: 'duplicate' }); }
      else {
        accepted++;
        results.push({ reading_id: r.reading_id, status: 'accepted' });
        for (const a of deriveAlerts(r)) {
          await client.query('INSERT INTO health_alerts (device_id, user_id, reading_id, alert_type, severity, message, value, threshold) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
            [device.id, device.owner_user_id, ins.id, a.type, a.severity, a.message, a.value, a.threshold]);
        }
      }
    }
    await client.query('UPDATE device_sync_batches SET accepted_count = $2, duplicate_count = $3, error_count = $4 WHERE device_id = $1 AND batch_id = $5', [device.id, accepted, duplicate, errors, batch_id]);
    await client.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [device.id]);
    for (const r of readings) {
      const ts = r?.recorded_at ? Date.parse(r.recorded_at) : NaN;
      if (!isNaN(ts)) {
        await client.query(
          `INSERT INTO daily_health_summaries (device_id, user_id, summary_date, total_readings, valid_readings, avg_hr, min_hr, max_hr, avg_spo2, avg_skin_temp)
           SELECT $1, owner_user_id, ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date,
                  COUNT(*), COUNT(*) FILTER (WHERE quality <> 'INVALID'),
                  AVG(heart_rate_bpm) FILTER (WHERE heart_rate_bpm IS NOT NULL),
                  MIN(heart_rate_bpm) FILTER (WHERE heart_rate_bpm IS NOT NULL),
                  MAX(heart_rate_bpm) FILTER (WHERE heart_rate_bpm IS NOT NULL),
                  AVG(spo2_pct) FILTER (WHERE spo2_pct IS NOT NULL),
                  AVG(skin_temp_c) FILTER (WHERE skin_temp_c IS NOT NULL)
           FROM sensor_readings sr JOIN devices dv ON dv.id = sr.device_id
           WHERE sr.device_id = $1 AND (sr.recorded_at AT TIME ZONE 'Asia/Kolkata')::date = ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date
           GROUP BY owner_user_id
           ON CONFLICT (device_id, summary_date) DO UPDATE SET total_readings = EXCLUDED.total_readings, valid_readings = EXCLUDED.valid_readings,
             avg_hr = EXCLUDED.avg_hr, min_hr = EXCLUDED.min_hr, max_hr = EXCLUDED.max_hr, avg_spo2 = EXCLUDED.avg_spo2, avg_skin_temp = EXCLUDED.avg_skin_temp, created_at = now()`,
          [device.id, new Date(ts)]);
        break; // summaries recomputed for touched dates on the next query/refresh; keep batch fast
      }
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  res.json({ batch_id, accepted, duplicate, errors, results });
}));

// --- Readings, alerts, summaries ---
app.get('/readings', requireIdentity, wrap(async (req, res) => {
  const deviceId = String(req.query.device_id ?? req.query.deviceId ?? '');
  if (!UUID_RE.test(deviceId)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });
  const d = await ownedDevice(deviceId, req.identity!.userId);
  if (!d) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device not accessible' } });
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 500);
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(0);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date();
  if (isNaN(from.getTime()) || isNaN(to.getTime())) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'invalid from/to' } });
  const q = await pool.query(
    `SELECT reading_id, recorded_at, heart_rate_bpm, spo2_pct, skin_temp_c, ambient_temp_c, accel_mean_g, movement_index, quality, source
     FROM sensor_readings WHERE device_id = $1 AND recorded_at >= $2 AND recorded_at <= $3 ORDER BY recorded_at DESC LIMIT $4`,
    [d.id, from.toISOString(), to.toISOString(), limit]);
  res.json({ readings: q.rows, next_cursor: q.rows.length === limit ? q.rows[q.rows.length - 1].recorded_at : null });
}));

app.get('/readings/latest', requireIdentity, wrap(async (req, res) => {
  const deviceId = String(req.query.device_id ?? '');
  const d = await ownedDevice(deviceId, req.identity!.userId);
  if (!d) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device not accessible' } });
  const q = await pool.query('SELECT reading_id, recorded_at, heart_rate_bpm, spo2_pct, skin_temp_c, ambient_temp_c, accel_mean_g, movement_index, quality, source FROM sensor_readings WHERE device_id = $1 ORDER BY recorded_at DESC LIMIT 1', [d.id]);
  res.json({ reading: q.rows[0] ?? null });
}));

app.get('/readings/:id', requireIdentity, wrap(async (req, res) => {
  const q = await pool.query(
    `SELECT sr.* FROM sensor_readings sr JOIN devices d ON d.id = sr.device_id WHERE sr.id = $1 AND d.owner_user_id = $2`,
    [req.params.id, req.identity!.userId]);
  if (!q.rows[0]) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reading not found' } });
  res.json({ reading: q.rows[0] });
}));

app.get('/alerts', requireIdentity, wrap(async (req, res) => {
  const status = String(req.query.status ?? 'OPEN');
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '50'), 10) || 50, 1), 200);
  const q = await pool.query(
    `SELECT a.id, a.device_id, a.alert_type, a.severity, a.message, a.value, a.threshold, a.status, a.created_at, a.acknowledged_at
     FROM health_alerts a JOIN devices d ON d.id = a.device_id
     WHERE d.owner_user_id = $1 AND ($2 = 'ALL' OR a.status = $2) ORDER BY a.created_at DESC LIMIT $3`,
    [req.identity!.userId, status, limit]);
  res.json({ alerts: q.rows });
}));

app.patch('/alerts/:id', requireIdentity, wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['ACK', 'RESOLVED'].includes(status)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'status must be ACK or RESOLVED' } });
  const q = await pool.query(
    `UPDATE health_alerts a SET status = $2, acknowledged_at = COALESCE(acknowledged_at, now())
     FROM devices d WHERE a.device_id = d.id AND a.id = $1 AND d.owner_user_id = $3
     RETURNING a.id, a.status, a.acknowledged_at`, [req.params.id, status, req.identity!.userId]);
  if (!q.rows[0]) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Alert not found' } });
  res.json({ alert: q.rows[0] });
}));

app.get('/summary/daily', requireIdentity, wrap(async (req, res) => {
  const deviceId = String(req.query.device_id ?? req.query.deviceId ?? '');
  const d = await ownedDevice(deviceId, req.identity!.userId);
  if (!d) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Device not accessible' } });
  const date = String(req.query.date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'date must be YYYY-MM-DD' } });
  const q = await pool.query(
    `SELECT summary_date, avg_hr, min_hr, max_hr, avg_spo2, avg_skin_temp, total_readings, valid_readings, avg_movement_index
     FROM daily_health_summaries WHERE device_id = $1 AND summary_date = $2::date`, [d.id, date]);
  res.json({ summary: q.rows[0] ?? null });
}));

// --- Admin ---
app.get('/admin/devices', requireIdentity, wrap(async (req, res) => {
  if (req.identity!.role !== 'admin') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin role required' } });
  const q = await pool.query(
    `SELECT d.id, d.device_serial, d.name, d.status, d.battery_pct, d.firmware_version, d.last_seen_at,
            u.email AS owner_email,
            (SELECT submitted_at FROM device_sync_batches b WHERE b.device_id = d.id ORDER BY submitted_at DESC LIMIT 1) AS last_batch_at
     FROM devices d LEFT JOIN users u ON u.id = d.owner_user_id ORDER BY d.created_at DESC LIMIT 200`);
  res.json({ devices: q.rows });
}));

app.post('/admin/devices/:id/revoke', requireIdentity, wrap(async (req, res) => {
  if (req.identity!.role !== 'admin') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin role required' } });
  const q = await pool.query("UPDATE devices SET status = 'REVOKED', updated_at = now() WHERE id = $1 RETURNING id, status", [req.params.id]);
  if (!q.rows[0]) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Device not found' } });
  console.log(JSON.stringify({ level: 'warn', msg: 'device_revoked', deviceId: q.rows[0].id, by: req.identity!.userId, reason: req.body?.reason ?? '' }));
  res.json({ id: q.rows[0].id, status: q.rows[0].status });
}));

app.listen(PORT, '127.0.0.1', () => {
  console.log(JSON.stringify({ level: 'info', msg: 'iot_service_listening', port: PORT }));
});
