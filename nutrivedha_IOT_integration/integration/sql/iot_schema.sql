-- NutriVedha IoT additive schema (PostgreSQL). Review before applying: prisma migrate dev
-- should generate the same shapes from integration/prisma/iot.prisma.
-- Existing tables (users etc.) are not modified. No diagnosis data is stored.

BEGIN;

CREATE TABLE IF NOT EXISTS devices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_serial    varchar(64) NOT NULL UNIQUE,
  name             varchar(100),
  firmware_version varchar(32),
  battery_pct      integer CHECK (battery_pct BETWEEN 0 AND 100),
  last_seen_at     timestamptz,
  status           varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED')),
  owner_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  pairing_state    varchar(16) NOT NULL DEFAULT 'UNCLAIMED' CHECK (pairing_state IN ('UNCLAIMED','CLAIMED')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);

CREATE TABLE IF NOT EXISTS device_pairing_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id  uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  code_hash  varchar(128) NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pairing_codes_device ON device_pairing_codes(device_id);
CREATE INDEX IF NOT EXISTS idx_pairing_codes_expires ON device_pairing_codes(expires_at);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id       uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  reading_id      varchar(64) NOT NULL,
  recorded_at     timestamptz NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now(),
  heart_rate_bpm  integer CHECK (heart_rate_bpm IS NULL OR heart_rate_bpm BETWEEN 20 AND 250),
  spo2_pct        numeric(5,2) CHECK (spo2_pct IS NULL OR spo2_pct BETWEEN 50 AND 100),
  skin_temp_c     numeric(5,2) CHECK (skin_temp_c IS NULL OR skin_temp_c BETWEEN -40 AND 85),
  ambient_temp_c  numeric(5,2) CHECK (ambient_temp_c IS NULL OR ambient_temp_c BETWEEN -40 AND 85),
  accel_mean_g    numeric(6,3) CHECK (accel_mean_g IS NULL OR accel_mean_g >= 0),
  movement_index  numeric(7,4) CHECK (movement_index IS NULL OR movement_index >= 0),
  hrv_ms          integer,
  quality         varchar(10) NOT NULL CHECK (quality IN ('GOOD','POOR','INVALID')),
  source          varchar(8) NOT NULL DEFAULT 'WIFI' CHECK (source IN ('BLE','WIFI')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_sensor_readings_device_reading UNIQUE (device_id, reading_id)
);
CREATE INDEX IF NOT EXISTS idx_sensor_readings_device_time ON sensor_readings(device_id, recorded_at);

CREATE TABLE IF NOT EXISTS health_alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id       uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  reading_id      uuid REFERENCES sensor_readings(id) ON DELETE SET NULL,
  alert_type      varchar(40) NOT NULL,
  severity        varchar(10) NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH')),
  message         varchar(255) NOT NULL,
  value           numeric(8,2),
  threshold       numeric(8,2),
  status          varchar(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACK','RESOLVED')),
  acknowledged_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_alerts_device_status ON health_alerts(device_id, status);
CREATE INDEX IF NOT EXISTS idx_alerts_created ON health_alerts(created_at);

CREATE TABLE IF NOT EXISTS daily_health_summaries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id          uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id            uuid REFERENCES users(id) ON DELETE SET NULL,
  summary_date       date NOT NULL,
  avg_hr             numeric(6,2),
  min_hr             integer,
  max_hr             integer,
  avg_spo2           numeric(5,2),
  avg_skin_temp      numeric(5,2),
  total_readings     integer NOT NULL DEFAULT 0,
  valid_readings     integer NOT NULL DEFAULT 0,
  avg_movement_index numeric(7,4),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_daily_summaries_device_date UNIQUE (device_id, summary_date)
);

CREATE TABLE IF NOT EXISTS device_sync_batches (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id         uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  batch_id          varchar(80) NOT NULL UNIQUE,
  record_count      integer NOT NULL DEFAULT 0,
  accepted_count    integer NOT NULL DEFAULT 0,
  duplicate_count   integer NOT NULL DEFAULT 0,
  error_count       integer NOT NULL DEFAULT 0,
  first_recorded_at timestamptz,
  last_recorded_at  timestamptz,
  submitted_at      timestamptz NOT NULL DEFAULT now(),
  received_at       timestamptz NOT NULL DEFAULT now(),
  transport         varchar(8) NOT NULL DEFAULT 'WIFI'
);
CREATE INDEX IF NOT EXISTS idx_sync_batches_device_time ON device_sync_batches(device_id, received_at);

COMMIT;
