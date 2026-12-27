-- Migration 004: platform operations (Member 4)
-- Run after initial_schema.sql, seed.sql and migration 002. Safe to run again.
-- notifications, audit_logs, activity_events and system_settings already exist, so they are altered, not recreated.
-- No Member 1 identity tables are created or changed. Actor and recipient ids have no foreign keys
-- because they can come from different identity tables owned by other members.

BEGIN;

-- ---------- Notifications ----------
CREATE TABLE IF NOT EXISTS notification_campaigns (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title         VARCHAR(200) NOT NULL,
    message       TEXT NOT NULL,
    audience      VARCHAR(50) NOT NULL,
    channels      JSONB NOT NULL DEFAULT '[]',
    recipient_ids JSONB,
    link          TEXT,
    status        VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                  CHECK (status IN ('DRAFT','SCHEDULED','SENDING','SENT','CANCELLED','FAILED')),
    scheduled_at  TIMESTAMPTZ,
    sent_at       TIMESTAMPTZ,
    created_by    UUID,
    metadata      JSONB NOT NULL DEFAULT '{}',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON notification_campaigns(status, scheduled_at);

ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS recipient_type  VARCHAR(30),
    ADD COLUMN IF NOT EXISTS recipient_id    UUID,
    ADD COLUMN IF NOT EXISTS type            VARCHAR(50),
    ADD COLUMN IF NOT EXISTS link            TEXT,
    ADD COLUMN IF NOT EXISTS priority        VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
    ADD COLUMN IF NOT EXISTS metadata        JSONB NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS read_at         TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at      TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS campaign_id     UUID REFERENCES notification_campaigns(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN';

-- Rows that only have user_id (old data and old code) get recipient fields filled in,
-- because other services switch to recipient_type once the column exists.
CREATE OR REPLACE FUNCTION m4_fill_notification_recipient() RETURNS trigger AS $$
BEGIN
    IF NEW.recipient_id IS NULL THEN NEW.recipient_id := NEW.user_id; END IF;
    IF NEW.recipient_type IS NULL AND NEW.user_id IS NOT NULL THEN
        SELECT CASE
                 WHEN UPPER(r.name) LIKE '%NUTRITIONIST%' THEN 'NUTRITIONIST'
                 WHEN UPPER(r.name) LIKE '%DOCTOR%' THEN 'DOCTOR'
                 WHEN UPPER(r.name) LIKE '%TRAINER%' OR UPPER(r.name) LIKE '%FITNESS%' THEN 'FITNESS_PARTNER'
                 WHEN UPPER(r.name) LIKE '%ADMIN%' THEN 'ADMIN'
                 ELSE 'USER'
               END
          INTO NEW.recipient_type
          FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.id = NEW.user_id;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notifications_recipient ON notifications;
CREATE TRIGGER trg_notifications_recipient BEFORE INSERT OR UPDATE ON notifications
    FOR EACH ROW EXECUTE FUNCTION m4_fill_notification_recipient();
UPDATE notifications SET recipient_id = user_id WHERE recipient_id IS NULL AND user_id IS NOT NULL;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS chk_notifications_recipient_type;
ALTER TABLE notifications ADD CONSTRAINT chk_notifications_recipient_type
    CHECK (recipient_type IN ('USER','DOCTOR','NUTRITIONIST','FITNESS_PARTNER','ADMIN'));
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_type, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(recipient_type, recipient_id)
    WHERE is_read = FALSE AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_campaign_recipient
    ON notifications(campaign_id, recipient_type, recipient_id) WHERE campaign_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS notification_preferences (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_type VARCHAR(30) NOT NULL CHECK (recipient_type IN ('USER','DOCTOR','NUTRITIONIST','FITNESS_PARTNER','ADMIN')),
    recipient_id   UUID NOT NULL,
    categories     JSONB NOT NULL DEFAULT '{"APPOINTMENT":true,"PRESCRIPTION":true,"DIET_PLAN":true,"ORDER":true,"MEMBERSHIP":true,"SESSION":true,"ASSIGNMENT":true,"ATTENDANCE":true,"SYSTEM":true,"BROADCAST":true,"PAYMENT":true}',
    channels       JSONB NOT NULL DEFAULT '{"inApp":true,"email":true,"sms":false,"push":true}',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (recipient_type, recipient_id)
);

-- ---------- Content ----------
CREATE TABLE IF NOT EXISTS announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL, body TEXT NOT NULL,
    audience VARCHAR(50) NOT NULL DEFAULT 'ALL', priority INTEGER NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT FALSE, published_at TIMESTAMPTZ,
    starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS faqs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question TEXT NOT NULL CHECK (LENGTH(TRIM(question)) > 0),
    answer TEXT NOT NULL CHECK (LENGTH(TRIM(answer)) > 0),
    category VARCHAR(80) NOT NULL DEFAULT 'GENERAL', audience TEXT[] NOT NULL DEFAULT '{ALL}',
    display_order INTEGER NOT NULL DEFAULT 0, is_published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS banners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL, image_url TEXT NOT NULL, link_url TEXT,
    position VARCHAR(50) NOT NULL DEFAULT 'HOME', display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE, is_published BOOLEAN NOT NULL DEFAULT FALSE,
    starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

-- ---------- Fluid themes (presets copied from the Admin frontend) ----------
CREATE TABLE IF NOT EXISTS fluid_themes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL UNIQUE, description TEXT,
    colors JSONB NOT NULL, fluid_config JSONB NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE, is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fluid_themes_default ON fluid_themes(is_default) WHERE is_default;

INSERT INTO fluid_themes (name, description, colors, fluid_config, is_default)
SELECT name, description, colors, fluid_config, is_default
  FROM jsonb_to_recordset($themes$[{"name":"Dark Electric Fluid Default","description":"High-intensity liquid smoke + cursor trails & autonomous glow across all 5 dark pages.","colors":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}},"fluid_config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":false,"flowSpeed":0.36,"fluidIntensity":0.504,"curlStrength":17.28,"splashForce":0.648,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z"},"is_default":true},{"name":"Calm Obsidian Glow","description":"Softer diffusion & slower swirl velocity for delicate low-glare reading.","colors":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}},"fluid_config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":true,"flowSpeed":0.65,"fluidIntensity":0.68,"curlStrength":22,"splashForce":0.9,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z"},"is_default":false},{"name":"Interactive Cursor Only","description":"Clean obsidian backdrop; fluid responds solely to mouse trails and click bursts.","colors":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}},"fluid_config":{"version":4,"enabled":true,"mode":"cursor_only","cursorRainbow":true,"flowSpeed":1,"fluidIntensity":0.98,"curlStrength":36,"splashForce":1.35,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z"},"is_default":false},{"name":"High-Velocity Prism Vortex","description":"Maximum curl vorticity & vibrant rainbow smoke dispersion on rapid sweeps.","colors":{"home":{"key":"home","label":"Home","tagline":"Electric Wellness","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"about":{"key":"about","label":"About","tagline":"Creative Trust","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"services":{"key":"services","label":"Services","tagline":"Healthcare Technology","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"developers":{"key":"developers","label":"Developers","tagline":"Innovation","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"},"contact":{"key":"contact","label":"Contact","tagline":"Warm Connection","enabled":true,"palette":["#2583FF","#00E5FF","#8855FF","#00E6B8"],"paletteNames":["Electric Blue","Cyan","Violet","Mint"],"bgPrimary":"#080B12","bgSecondary":"#0D1220","surfaceDark":"#111827","navbarBg":"#080B12","navbarBorder":"#1E293B","navbarText":"#F8FAFC","navbarAccent":"#00E5FF","navbarCtaBg":"#00E5FF","navbarCtaText":"#080B12"}},"fluid_config":{"version":4,"enabled":true,"mode":"cursor_and_auto","cursorRainbow":true,"flowSpeed":1.3,"fluidIntensity":1.15,"curlStrength":44,"splashForce":1.5,"dyeDissipation":2.6,"velocityDissipation":1.4,"updatedAt":"2026-12-06T00:00:00Z"},"is_default":false}]$themes$::jsonb)
       AS t(name text, description text, colors jsonb, fluid_config jsonb, is_default boolean)
 WHERE NOT EXISTS (SELECT 1 FROM fluid_themes);

-- ---------- Audit ----------
ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS actor_role  VARCHAR(50),
    ADD COLUMN IF NOT EXISTS target_type VARCHAR(100),
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS ip_address  VARCHAR(64),
    ADD COLUMN IF NOT EXISTS user_agent  TEXT;

-- Fills the older required columns, which the AU1 request does not send.
CREATE OR REPLACE FUNCTION m4_fill_audit_log() RETURNS trigger AS $$
BEGIN
    NEW.service_name    := COALESCE(NEW.service_name, 'unknown');
    NEW.actor_type      := COALESCE(NEW.actor_type, NEW.actor_role, 'SYSTEM');
    NEW.actor_role      := COALESCE(NEW.actor_role, NEW.actor_type);
    NEW.target_resource := COALESCE(NEW.target_resource, NEW.target_type, 'UNKNOWN');
    NEW.target_type     := COALESCE(NEW.target_type, NEW.target_resource);
    RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_audit_logs_fill ON audit_logs;
CREATE TRIGGER trg_audit_logs_fill BEFORE INSERT ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION m4_fill_audit_log();

CREATE OR REPLACE FUNCTION m4_audit_append_only() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION m4_audit_append_only();
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_retention_policy (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    retention_days INTEGER NOT NULL DEFAULT 365 CHECK (retention_days >= 30),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO audit_retention_policy (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

-- ---------- Activity events (AU3 eventType -> event_name, actorId -> user_id) ----------
ALTER TABLE activity_events
    ADD COLUMN IF NOT EXISTS actor_role  VARCHAR(50),
    ADD COLUMN IF NOT EXISTS entity_type VARCHAR(100),
    ADD COLUMN IF NOT EXISTS entity_id   VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_activity_events_name ON activity_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_actor ON activity_events(user_id, created_at DESC);

-- ---------- Settings, maintenance, monitoring, security ----------
ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS updated_by UUID;
INSERT INTO system_settings (key, value, description) VALUES
    ('platform.site_name', '"NutriVedha"', 'Site name'),
    ('platform.default_language', '"en"', 'Default language'),
    ('platform.timezone', '"Asia/Kolkata"', 'Platform timezone'),
    ('platform.currency', '"INR"', 'Platform currency')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS maintenance_settings (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    message TEXT NOT NULL DEFAULT 'System maintenance is in progress.',
    starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
    allowed_roles TEXT[] NOT NULL DEFAULT '{ADMIN}',
    updated_by UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
INSERT INTO maintenance_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS service_health_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_id VARCHAR(50) NOT NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('HEALTHY','DEGRADED','DOWN')),
    response_time_ms INTEGER CHECK (response_time_ms >= 0),
    version VARCHAR(30), uptime_seconds BIGINT,
    metadata JSONB NOT NULL DEFAULT '{}',
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_health_checks_history ON service_health_checks(service_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS security_policies (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    min_password_length INTEGER NOT NULL DEFAULT 8 CHECK (min_password_length BETWEEN 8 AND 128),
    password_complexity JSONB NOT NULL DEFAULT '{"uppercase":true,"lowercase":true,"number":true,"symbol":false}',
    max_login_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_login_attempts BETWEEN 3 AND 20),
    lockout_minutes INTEGER NOT NULL DEFAULT 15 CHECK (lockout_minutes BETWEEN 1 AND 1440),
    session_timeout_minutes INTEGER NOT NULL DEFAULT 60 CHECK (session_timeout_minutes BETWEEN 5 AND 1440),
    cookie_flags JSONB NOT NULL DEFAULT '{"httpOnly":true,"secure":true,"sameSite":"lax"}',
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO security_policies (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

COMMIT;

-- Rollback strategy (manual, development only; back up first):
--   DROP the triggers and m4_* functions above, then drop the tables this file created:
--   notification_preferences, announcements, faqs, banners, fluid_themes, audit_retention_policy,
--   maintenance_settings, service_health_checks, security_policies, notification_campaigns
--   (after dropping notifications.campaign_id). Keep the added columns on the four existing
--   tables, because dropping them loses data.
