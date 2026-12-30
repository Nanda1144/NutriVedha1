-- =============================================================================
-- NutriVedha Migration 004: Platform Operations (Notifications, Content,
-- Audit, Activity, Maintenance & Settings)
-- Idempotent, additive migration for Member 4 owned tables.
-- Safe to run after initial_schema.sql and/or 002_clinical_and_nutrition.sql.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- Notifications: extend legacy table with multi-recipient routing + metadata.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS category VARCHAR(50) NOT NULL DEFAULT 'GENERAL';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_type VARCHAR(30);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_id TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type VARCHAR(80);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

UPDATE notifications
SET recipient_type = COALESCE(recipient_type, 'USER'),
    recipient_id = COALESCE(recipient_id, user_id::text),
    type = COALESCE(type, category, 'GENERAL'),
    priority = COALESCE(priority, 'NORMAL')
WHERE recipient_type IS NULL OR recipient_id IS NULL OR type IS NULL OR priority IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'notifications' AND column_name = 'read'
  ) THEN
    EXECUTE 'UPDATE notifications SET is_read = TRUE WHERE is_read = FALSE AND read IS TRUE';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_notifications_recipient_type'
  ) THEN
    ALTER TABLE notifications
      ADD CONSTRAINT chk_notifications_recipient_type
      CHECK (recipient_type IS NULL OR recipient_type IN ('USER','DOCTOR','NUTRITIONIST','FITNESS_PARTNER','ADMIN'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_notifications_priority'
  ) THEN
    ALTER TABLE notifications
      ADD CONSTRAINT chk_notifications_priority
      CHECK (priority IN ('LOW','NORMAL','HIGH','CRITICAL'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON notifications(recipient_type, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON notifications(recipient_type, recipient_id, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications(user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- Notification preferences & campaigns.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_preferences (
    recipient_type VARCHAR(30) NOT NULL
        CHECK (recipient_type IN ('USER','DOCTOR','NUTRITIONIST','FITNESS_PARTNER','ADMIN')),
    recipient_id TEXT NOT NULL,
    preferences JSONB NOT NULL DEFAULT '{}'::JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (recipient_type, recipient_id)
);

CREATE TABLE IF NOT EXISTS notification_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'SYSTEM',
    audience VARCHAR(200) NOT NULL DEFAULT 'ALL_USERS',
    channels TEXT[] NOT NULL DEFAULT ARRAY['IN_APP']::TEXT[],
    status VARCHAR(20) NOT NULL DEFAULT 'SENT'
        CHECK (status IN ('SCHEDULED','SENDING','SENT','FAILED','CANCELLED')),
    scheduled_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    created_by VARCHAR(100),
    stats JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_created
  ON notification_campaigns(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_campaigns_status
  ON notification_campaigns(status);

-- -----------------------------------------------------------------------------
-- Public content: banners, FAQs, announcements.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS banners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    subtitle VARCHAR(300) NOT NULL DEFAULT '',
    target_url TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('PUBLISHED','DRAFT','ARCHIVED')),
    placement VARCHAR(30) NOT NULL DEFAULT 'HERO'
        CHECK (placement IN ('HERO','PROMO_STRIP','FOOTER_CALLOUT')),
    priority INTEGER NOT NULL DEFAULT 0,
    display_order INTEGER NOT NULL DEFAULT 0,
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    created_by VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_banners_status ON banners(status, priority DESC);

CREATE TABLE IF NOT EXISTS faqs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
    audience TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_faqs_published_order ON faqs(is_published, display_order);

CREATE TABLE IF NOT EXISTS announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(30) NOT NULL DEFAULT 'INFO'
        CHECK (type IN ('INFO','MAINTENANCE','PROMOTION','CRITICAL')),
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    target_audience VARCHAR(50) NOT NULL DEFAULT 'ALL',
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    created_by VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_announcements_published ON announcements(is_published, created_at DESC);

-- -----------------------------------------------------------------------------
-- Audit logs: extend legacy table + append-only enforcement.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_name VARCHAR(50) NOT NULL DEFAULT 'internal-service',
    actor_type VARCHAR(50) NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,
    target_resource VARCHAR(100) NOT NULL,
    target_id VARCHAR(100),
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS service_name VARCHAR(50) NOT NULL DEFAULT 'legacy-service';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_type VARCHAR(50) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_id VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS action VARCHAR(100) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS target_resource VARCHAR(100) NOT NULL DEFAULT 'unknown';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS target_id VARCHAR(100);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS metadata JSONB;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(50);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS target_type VARCHAR(100);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS ip_address VARCHAR(100);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'user_id'
  ) THEN
    EXECUTE 'UPDATE audit_logs SET actor_id = user_id::text WHERE actor_id = '''' AND user_id IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'entity'
  ) THEN
    EXECUTE 'UPDATE audit_logs SET target_resource = entity WHERE target_resource = ''unknown'' AND entity IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'audit_logs' AND column_name = 'meta'
  ) THEN
    BEGIN
      EXECUTE 'UPDATE audit_logs SET metadata = meta::jsonb WHERE metadata IS NULL AND meta IS NOT NULL';
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'Skipped legacy audit_logs.meta to metadata backfill because meta contains non-JSON values.';
    END;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
UPDATE audit_logs
SET actor_role = COALESCE(actor_role, actor_type),
    target_type = COALESCE(target_type, target_resource),
    timestamp = COALESCE(timestamp, created_at)
WHERE actor_role IS NULL OR target_type IS NULL OR timestamp IS NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are not permitted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- Activity events indexes and legacy-table compatibility.
-- -----------------------------------------------------------------------------
ALTER TABLE activity_events ADD COLUMN IF NOT EXISTS event_name VARCHAR(100) NOT NULL DEFAULT 'legacy_event';
ALTER TABLE activity_events ADD COLUMN IF NOT EXISTS event_data JSONB;
ALTER TABLE activity_events ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'activity_events' AND column_name = 'event'
  ) THEN
    EXECUTE 'UPDATE activity_events SET event_name = event WHERE event_name = ''legacy_event'' AND event IS NOT NULL';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_activity_events_name_created
  ON activity_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_created
  ON activity_events(created_at DESC);

-- -----------------------------------------------------------------------------
-- Maintenance settings singleton.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS maintenance_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    message TEXT NOT NULL DEFAULT 'NutriVedha is temporarily undergoing scheduled maintenance. Please try again shortly.',
    allowed_roles TEXT[] NOT NULL DEFAULT ARRAY['ADMIN','SUPER_ADMIN']::TEXT[],
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO maintenance_settings (id, enabled, message, allowed_roles)
VALUES (1, FALSE, 'NutriVedha is temporarily undergoing scheduled maintenance. Please try again shortly.', ARRAY['ADMIN','SUPER_ADMIN']::TEXT[])
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- System settings (created by initial_schema.sql on fresh databases).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- Default settings / sample content (idempotent).
-- -----------------------------------------------------------------------------
INSERT INTO system_settings (key, value, description) VALUES
  ('platform.maintenance_mode', 'false'::jsonb, 'Whether the platform is in maintenance mode'),
  ('platform.public_theme', '{"name":"default","primaryColor":"#2f6f4e","accentColor":"#c9a227"}'::jsonb, 'Public theme configuration')
ON CONFLICT (key) DO NOTHING;

INSERT INTO banners (id, title, subtitle, target_url, image_url, status, placement, priority, display_order)
VALUES (
  '99999999-0000-4000-8000-000000000001',
  'Ayurveda for Everyday Balance',
  'Personalized nutrition, clinical guidance and mindful fitness in one place.',
  '/marketplace',
  '',
  'PUBLISHED',
  'HERO',
  10,
  1
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO faqs (id, question, answer, category, audience, is_published, display_order)
VALUES (
  '99999999-0000-4000-8000-000000000101',
  'How do I book a telemedicine consultation?',
  'Choose a verified doctor, select an available slot, and confirm your appointment from the Telemedicine section.',
  'TELEMEDICINE',
  ARRAY['ALL']::TEXT[],
  TRUE,
  1
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO announcements (id, title, message, type, is_published, target_audience)
VALUES (
  '99999999-0000-4000-8000-000000000201',
  'Welcome to NutriVedha',
  'Your integrated Ayurvedic health, nutrition and wellness platform is ready to use.',
  'INFO',
  TRUE,
  'ALL'
)
ON CONFLICT (id) DO NOTHING;

-- Rollback (manual):
-- DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
-- DROP FUNCTION IF EXISTS prevent_audit_log_mutation();
-- ALTER TABLE notifications DROP COLUMN IF EXISTS metadata, ...;
-- DROP TABLE IF EXISTS notification_campaigns, notification_preferences, banners, faqs, announcements, maintenance_settings;

-- -----------------------------------------------------------------------------
-- Service monitoring history (MO1, MO3). Safe to run again.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_health_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_id VARCHAR(50) NOT NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('HEALTHY','DEGRADED','DOWN')),
    response_time_ms INTEGER NOT NULL CHECK (response_time_ms >= 0),
    version VARCHAR(30),
    uptime_seconds BIGINT,
    database_status VARCHAR(10),
    checked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_service_health_checks_history
  ON service_health_checks(service_id, checked_at DESC);

-- -----------------------------------------------------------------------------
-- Admin authentication and governance (AA1-AA7), security policy, themes (ST3, ST4).
-- Adds columns to identity tables (Member 1). Safe to run again.
-- -----------------------------------------------------------------------------
ALTER TABLE admin_accounts
  ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invite_token_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64),
  ADD COLUMN IF NOT EXISTS user_agent TEXT,
  ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deletion_reason TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS security_policies (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_password_length INTEGER NOT NULL DEFAULT 8 CHECK (min_password_length BETWEEN 8 AND 64),
  require_complexity BOOLEAN NOT NULL DEFAULT TRUE,
  max_login_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_login_attempts BETWEEN 3 AND 20),
  lockout_minutes INTEGER NOT NULL DEFAULT 15 CHECK (lockout_minutes BETWEEN 1 AND 1440),
  session_timeout_minutes INTEGER NOT NULL DEFAULT 60 CHECK (session_timeout_minutes BETWEEN 5 AND 1440),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO security_policies (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS fluid_themes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  config JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fluid_themes_default ON fluid_themes(is_default) WHERE is_default;

INSERT INTO fluid_themes (name, description, config, is_default)
SELECT name, description, config, is_default FROM jsonb_to_recordset($themes$[{"name":"Dark Electric Fluid Default","description":"High-intensity liquid smoke + cursor trails & autonomous glow across all 5 dark pages.","config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":false,"flowSpeed":0.36,"fluidIntensity":0.504,"curlStrength":17.28,"splashForce":0.648,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z","pages":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}}},"is_default":true},{"name":"Calm Obsidian Glow","description":"Softer diffusion & slower swirl velocity for delicate low-glare reading.","config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":true,"flowSpeed":0.65,"fluidIntensity":0.68,"curlStrength":22,"splashForce":0.9,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z","pages":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}}},"is_default":false},{"name":"Interactive Cursor Only","description":"Clean obsidian backdrop; fluid responds solely to mouse trails and click bursts.","config":{"version":4,"enabled":true,"mode":"cursor_only","cursorRainbow":true,"flowSpeed":1,"fluidIntensity":0.98,"curlStrength":36,"splashForce":1.35,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z","pages":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}}},"is_default":false},{"name":"High-Velocity Prism Vortex","description":"Maximum curl vorticity & vibrant rainbow smoke dispersion on rapid sweeps.","config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":true,"flowSpeed":1.3,"fluidIntensity":1.15,"curlStrength":44,"splashForce":1.5,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z","pages":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}}},"is_default":false}]$themes$::jsonb)
  AS t(name text, description text, config jsonb, is_default boolean)
WHERE NOT EXISTS (SELECT 1 FROM fluid_themes);

-- Permission for banners, FAQs and announcements (the code the Admin frontend uses).
INSERT INTO permissions (code, description) VALUES ('content:write', 'Manage banners, FAQs and announcements')
ON CONFLICT (code) DO NOTHING;
INSERT INTO roles (name, description) VALUES ('CONTENT_MANAGER', 'Manages content and announcements')
ON CONFLICT (name) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
    ON (r.name = 'Admin' AND p.code = 'content:write')
    OR (r.name = 'CONTENT_MANAGER' AND p.code IN ('content:write', 'notifications:broadcast'))
ON CONFLICT DO NOTHING;
