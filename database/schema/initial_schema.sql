-- Canonical NutriVedha schema snapshot: legacy baseline plus applied migrations 002 and 004.
-- Migrations remain idempotent when re-run against this snapshot.

-- =========================================================================
-- NutriVedha Phase 1 Master DDL Schema
-- Database: PostgreSQL 16
-- =========================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =========================================================================
-- 1. AUTH SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20) UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);

CREATE TABLE IF NOT EXISTS admin_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(150) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'Admin',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    admin_id UUID REFERENCES admin_accounts(id) ON DELETE CASCADE,
    token_hash VARCHAR(255) UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_token_owner CHECK (
        (user_id IS NOT NULL AND admin_id IS NULL) OR
        (user_id IS NULL AND admin_id IS NOT NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_admin_id ON refresh_tokens(admin_id);

-- =========================================================================
-- 2. USER SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS user_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    gender VARCHAR(20),
    date_of_birth DATE,
    height_cm NUMERIC(5,2),
    weight_kg NUMERIC(5,2),
    primary_dosha VARCHAR(20),
    secondary_dosha VARCHAR(20),
    blood_group VARCHAR(10),
    avatar_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    address_line1 VARCHAR(255) NOT NULL,
    address_line2 VARCHAR(255),
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    postal_code VARCHAR(20) NOT NULL,
    country VARCHAR(100) NOT NULL DEFAULT 'India',
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_user_addresses_user_id ON user_addresses(user_id);

CREATE TABLE IF NOT EXISTS user_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    sms_notifications BOOLEAN NOT NULL DEFAULT FALSE,
    push_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    dietary_preference VARCHAR(50) DEFAULT 'Vegetarian',
    allergies TEXT[] DEFAULT ARRAY[]::TEXT[],
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =========================================================================
-- 3. MEDICAL SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS medical_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    report_title VARCHAR(200) NOT NULL,
    report_type VARCHAR(100) NOT NULL,
    encrypted_data TEXT NOT NULL,
    iv VARCHAR(64) NOT NULL,
    auth_tag VARCHAR(64) NOT NULL,
    wrapped_data_key TEXT NOT NULL DEFAULT '',
    wrapped_key_iv VARCHAR(64) NOT NULL DEFAULT '',
    wrapped_key_auth_tag VARCHAR(64) NOT NULL DEFAULT '',
    key_version INTEGER NOT NULL DEFAULT 1,
    encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM',
    file_reference TEXT,
    file_size_bytes BIGINT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_medical_reports_user_id ON medical_reports(user_id);

-- =========================================================================
-- 4. AI SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS ai_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    request_type VARCHAR(50) NOT NULL,
    input_symptoms TEXT,
    image_url TEXT,
    ai_response JSONB NOT NULL,
    model_used VARCHAR(50) NOT NULL,
    is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_requests_user_id ON ai_requests(user_id);

CREATE TABLE IF NOT EXISTS diet_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dosha_type VARCHAR(50) NOT NULL,
    budget_limit NUMERIC(10,2),
    plan_structure JSONB NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_diet_plans_user_id ON diet_plans(user_id);

CREATE TABLE IF NOT EXISTS saved_recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipe_title VARCHAR(200) NOT NULL,
    ingredients JSONB NOT NULL,
    instructions TEXT NOT NULL,
    dosha_affinity VARCHAR(50),
    saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_saved_recipes_user_id ON saved_recipes(user_id);

-- =========================================================================
-- 5. TELEMEDICINE SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS doctor_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    specialization VARCHAR(150) NOT NULL,
    experience_years INT NOT NULL DEFAULT 1,
    registration_number VARCHAR(100) UNIQUE NOT NULL,
    consultation_fee NUMERIC(10,2) NOT NULL,
    rating NUMERIC(3,2) NOT NULL DEFAULT 5.0,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE RESTRICT,
    appointment_time TIMESTAMPTZ NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'REQUESTED',
    consultation_type VARCHAR(50) NOT NULL DEFAULT 'VIDEO',
    meeting_url TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_appointments_user_id ON appointments(user_id);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_id ON appointments(doctor_id);

-- =========================================================================
-- 6. MARKETPLACE SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS product_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) UNIQUE NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES product_categories(id) ON DELETE RESTRICT,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    price NUMERIC(10,2) NOT NULL,
    stock_quantity INT NOT NULL DEFAULT 0,
    unit VARCHAR(50) NOT NULL DEFAULT 'grams',
    origin_region VARCHAR(100),
    is_organic BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    image_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);

CREATE TABLE IF NOT EXISTS wishlists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS carts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =========================================================================
-- 7. ORDERS SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number VARCHAR(50) UNIQUE NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    delivery_address_id UUID NOT NULL REFERENCES user_addresses(id) ON DELETE RESTRICT,
    total_amount NUMERIC(10,2) NOT NULL,
    discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    final_amount NUMERIC(10,2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10,2) NOT NULL,
    subtotal NUMERIC(10,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);

CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID UNIQUE NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    transaction_reference VARCHAR(100) UNIQUE NOT NULL,
    payment_gateway VARCHAR(50) NOT NULL,
    amount NUMERIC(10,2) NOT NULL,
    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tracking_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    milestone VARCHAR(50) NOT NULL,
    location VARCHAR(150),
    notes TEXT,
    event_time TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tracking_events_order_id ON tracking_events(order_id);

-- =========================================================================
-- 8. FITNESS SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS fitness_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    routine_name VARCHAR(150) NOT NULL,
    routine_type VARCHAR(50) NOT NULL,
    duration_minutes INT NOT NULL,
    calories_burned INT,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_fitness_logs_user_id ON fitness_logs(user_id);

-- =========================================================================
-- 9. NOTIFICATION SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);

-- =========================================================================
-- 10. ANALYTICS SERVICE TABLES
-- =========================================================================

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_name VARCHAR(50) NOT NULL,
    actor_type VARCHAR(50) NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,
    target_resource VARCHAR(100) NOT NULL,
    target_id VARCHAR(100),
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_service ON audit_logs(service_name, created_at DESC);

CREATE TABLE IF NOT EXISTS activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    event_name VARCHAR(100) NOT NULL,
    event_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_activity_events_user_id ON activity_events(user_id);

CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ===== 002_clinical_and_nutrition.sql =====
-- =============================================================================
-- NutriVedha Migration 002 â€” Clinical & Nutrition (Member 2)
-- Idempotent, forward-only migration.
-- Owned tables: AI, Medical vault, Doctor/Telemedicine, Nutritionist, Nutrition,
-- food/tracking. Upgrades legacy initial_schema.sql tables in place and is safe on fresh databases.
-- Rollback: see comment block at bottom of file.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared updated_at trigger function.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- AI SERVICE TABLES
-- =============================================================================

CREATE TABLE IF NOT EXISTS ai_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    request_type VARCHAR(50) NOT NULL,
    input_symptoms TEXT,
    input_text TEXT,
    image_url TEXT,
    image_file_name VARCHAR(255),
    image_file_type VARCHAR(100),
    image_file_size INTEGER,
    conversation_id UUID,
    ai_response JSONB NOT NULL DEFAULT '{}'::JSONB,
    model_used VARCHAR(120) NOT NULL DEFAULT 'deterministic-fallback',
    is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS request_type VARCHAR(50) NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS input_symptoms TEXT;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS input_text TEXT;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS image_file_name VARCHAR(255);
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS image_file_type VARCHAR(100);
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS image_file_size INTEGER;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS conversation_id UUID;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS ai_response JSONB NOT NULL DEFAULT '{}'::JSONB;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS model_used VARCHAR(120) NOT NULL DEFAULT 'deterministic-fallback';
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS is_fallback BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS metadata JSONB;
ALTER TABLE ai_requests ALTER COLUMN model_used TYPE VARCHAR(120);
DO $$
BEGIN
  -- Legacy initial_schema.sql required type/prompt/response columns that the new service does not populate.
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ai_requests' AND column_name = 'type') THEN
    ALTER TABLE ai_requests ALTER COLUMN type DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ai_requests' AND column_name = 'prompt') THEN
    ALTER TABLE ai_requests ALTER COLUMN prompt DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ai_requests' AND column_name = 'response') THEN
    ALTER TABLE ai_requests ALTER COLUMN response DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ai_requests' AND column_name = 'used_live') THEN
    ALTER TABLE ai_requests ALTER COLUMN used_live SET DEFAULT FALSE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_ai_requests_user_created ON ai_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_requests_type ON ai_requests(request_type);
CREATE INDEX IF NOT EXISTS idx_ai_requests_conversation ON ai_requests(conversation_id);

CREATE TABLE IF NOT EXISTS diet_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL DEFAULT 'Personalized Ayurvedic Diet Plan',
    target_dosha VARCHAR(50) NOT NULL DEFAULT 'Vata',
    budget_weekly_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
    weekly_plan JSONB NOT NULL DEFAULT '[]'::JSONB,
    grocery_list JSONB NOT NULL DEFAULT '[]'::JSONB,
    doctor_verified BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Legacy columns from initial_schema.sql are made nullable for compatibility.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'diet_plans' AND column_name = 'dosha_type') THEN
    ALTER TABLE diet_plans ALTER COLUMN dosha_type DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'diet_plans' AND column_name = 'plan_structure') THEN
    ALTER TABLE diet_plans ALTER COLUMN plan_structure DROP NOT NULL;
  END IF;
END $$;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS title VARCHAR(255) NOT NULL DEFAULT 'Personalized Ayurvedic Diet Plan';
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS target_dosha VARCHAR(50) NOT NULL DEFAULT 'Vata';
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS budget_weekly_inr NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS weekly_plan JSONB NOT NULL DEFAULT '[]'::JSONB;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS grocery_list JSONB NOT NULL DEFAULT '[]'::JSONB;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS doctor_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE diet_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
DECLARE c RECORD;
BEGIN
  -- Legacy diet_plans status enum conflicts with the new lifecycle (which uses is_active).
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'diet_plans'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE diet_plans DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'diet_plans' AND column_name = 'health_snapshot') THEN
    ALTER TABLE diet_plans ALTER COLUMN health_snapshot DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'diet_plans' AND column_name = 'meals') THEN
    ALTER TABLE diet_plans ALTER COLUMN meals DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'diet_plans' AND column_name = 'status') THEN
    ALTER TABLE diet_plans ALTER COLUMN status DROP NOT NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_diet_plans_user_id ON diet_plans(user_id);
CREATE INDEX IF NOT EXISTS idx_diet_plans_user_created ON diet_plans(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_diet_plan_per_user ON diet_plans(user_id) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS saved_recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipe_id UUID,
    recipe_title VARCHAR(255) NOT NULL,
    category VARCHAR(100),
    description TEXT,
    image_url TEXT,
    ingredients JSONB NOT NULL DEFAULT '[]'::JSONB,
    instructions JSONB NOT NULL DEFAULT '[]'::JSONB,
    dosha_affinity TEXT[] DEFAULT ARRAY[]::TEXT[],
    prep_time_minutes INTEGER,
    cook_time_minutes INTEGER,
    servings INTEGER,
    calories_per_serving NUMERIC(10,2),
    ayurvedic_benefits TEXT[] DEFAULT ARRAY[]::TEXT[],
    is_favorite BOOLEAN NOT NULL DEFAULT TRUE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'saved_recipes' AND column_name = 'instructions' AND data_type = 'text') THEN
    ALTER TABLE saved_recipes ALTER COLUMN instructions TYPE JSONB USING to_jsonb(instructions);
  END IF;
END $$;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'saved_recipes' AND column_name = 'dosha_affinity' AND data_type <> 'ARRAY'
  ) THEN
    ALTER TABLE saved_recipes DROP COLUMN dosha_affinity;
    ALTER TABLE saved_recipes ADD COLUMN dosha_affinity TEXT[] DEFAULT ARRAY[]::TEXT[];
  END IF;
END $$;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS recipe_id UUID;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS prep_time_minutes INTEGER;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS category VARCHAR(100);
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS cook_time_minutes INTEGER;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS servings INTEGER;
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS calories_per_serving NUMERIC(10,2);
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS ayurvedic_benefits TEXT[];
ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE saved_recipes ALTER COLUMN ingredients SET DEFAULT '[]'::JSONB;
ALTER TABLE saved_recipes ALTER COLUMN instructions SET DEFAULT '[]'::JSONB;
CREATE INDEX IF NOT EXISTS idx_saved_recipes_user_id ON saved_recipes(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_saved_recipe_user_title ON saved_recipes(user_id, recipe_title);

-- =============================================================================
-- MEDICAL VAULT TABLES
-- =============================================================================

CREATE TABLE IF NOT EXISTS medical_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    report_title VARCHAR(255) NOT NULL,
    report_type VARCHAR(100) NOT NULL,
    report_date DATE,
    file_name VARCHAR(255) NOT NULL DEFAULT 'report',
    file_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    file_reference TEXT,
    encrypted_data TEXT NOT NULL,
    iv VARCHAR(64) NOT NULL,
    auth_tag VARCHAR(64) NOT NULL,
    wrapped_data_key TEXT NOT NULL DEFAULT '',
    wrapped_key_iv VARCHAR(64) NOT NULL DEFAULT '',
    wrapped_key_auth_tag VARCHAR(64) NOT NULL DEFAULT '',
    key_version INTEGER NOT NULL DEFAULT 1,
    encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM',
    preview_snippet TEXT,
    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS report_title VARCHAR(255) NOT NULL DEFAULT 'Medical Report';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS report_type VARCHAR(100) NOT NULL DEFAULT 'Other';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS report_date DATE;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS file_name VARCHAR(255) NOT NULL DEFAULT 'report';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS file_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT NOT NULL DEFAULT 0;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS file_reference TEXT;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS iv VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS auth_tag VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_data_key TEXT NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_key_iv VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_key_auth_tag VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS key_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS preview_snippet TEXT;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  -- Legacy medical_reports used a required free-text date column.
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'medical_reports' AND column_name = 'date') THEN
    ALTER TABLE medical_reports ALTER COLUMN date DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'medical_reports' AND column_name = 'created_at') THEN
    EXECUTE 'UPDATE medical_reports SET uploaded_at = created_at WHERE uploaded_at IS NULL';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_medical_reports_user_uploaded ON medical_reports(user_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_medical_reports_user_type ON medical_reports(user_id, report_type);

CREATE TABLE IF NOT EXISTS report_access_grants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id UUID NOT NULL REFERENCES medical_reports(id) ON DELETE CASCADE,
    grantee_type VARCHAR(30) NOT NULL CHECK (grantee_type IN ('DOCTOR', 'NUTRITIONIST')),
    grantee_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'GRANTED' CHECK (status IN ('GRANTED', 'REVOKED', 'DENIED', 'EXPIRED')),
    access_note TEXT,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_report_grants_report ON report_access_grants(report_id);
CREATE INDEX IF NOT EXISTS idx_report_grants_grantee ON report_access_grants(grantee_type, grantee_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_report_grant
    ON report_access_grants(report_id, grantee_type, grantee_id)
    WHERE status = 'GRANTED';

CREATE TABLE IF NOT EXISTS report_access_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id UUID NOT NULL REFERENCES medical_reports(id) ON DELETE CASCADE,
    grantee_type VARCHAR(30) NOT NULL,
    grantee_id UUID,
    actor_user_id UUID,
    action VARCHAR(30) NOT NULL,
    ip_address VARCHAR(100),
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_report_access_logs_report ON report_access_logs(report_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_access_logs_grantee ON report_access_logs(grantee_type, grantee_id);

-- =============================================================================
-- DOCTOR PROFILE, VERIFICATION & SETTINGS
-- =============================================================================

CREATE TABLE IF NOT EXISTS doctor_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    full_name VARCHAR(200) NOT NULL DEFAULT '',
    email VARCHAR(255),
    mobile VARCHAR(30),
    avatar_url TEXT,
    specialization VARCHAR(150) NOT NULL DEFAULT 'Kaya Chikitsa (General Medicine)',
    qualifications VARCHAR(255) NOT NULL DEFAULT '',
    registration_number VARCHAR(100) UNIQUE NOT NULL,
    experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
    hospital VARCHAR(255) NOT NULL DEFAULT '',
    clinic_address TEXT NOT NULL DEFAULT '',
    city VARCHAR(100) NOT NULL DEFAULT '',
    state VARCHAR(100) NOT NULL DEFAULT '',
    languages TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    bio TEXT NOT NULL DEFAULT '',
    consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (consultation_fee >= 0),
    consultation_modes TEXT[] NOT NULL DEFAULT ARRAY['Video']::TEXT[],
    working_hours VARCHAR(120) NOT NULL DEFAULT '',
    council VARCHAR(200) NOT NULL DEFAULT '',
    year_of_registration VARCHAR(20) NOT NULL DEFAULT '',
    rating NUMERIC(3,2) NOT NULL DEFAULT 5.0,
    review_count INTEGER NOT NULL DEFAULT 0,
    verification_status VARCHAR(40) NOT NULL DEFAULT 'NOT_SUBMITTED'
        CHECK (verification_status IN ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','APPROVED','REJECTED','ADDITIONAL_DOCUMENTS','SUSPENDED','INACTIVE')),
    verification_remarks TEXT,
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID,
    approved_at TIMESTAMPTZ,
    admin_notes TEXT,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Upgrade older initial_schema doctor_profiles if present.
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS registration_number VARCHAR(100);
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS experience_years INTEGER NOT NULL DEFAULT 0;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS full_name VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS email VARCHAR(255);
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS mobile VARCHAR(30);
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS qualifications VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS hospital VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS clinic_address TEXT NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS city VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS state VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS languages TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS consultation_modes TEXT[] NOT NULL DEFAULT ARRAY['Video']::TEXT[];
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS working_hours VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS council VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS year_of_registration VARCHAR(20) NOT NULL DEFAULT '';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS rating NUMERIC(3,2) NOT NULL DEFAULT 5.0;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS review_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) NOT NULL DEFAULT 'NOT_SUBMITTED';
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS verification_remarks TEXT;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS reviewed_by UUID;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS admin_notes TEXT;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS is_available BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'name') THEN
    ALTER TABLE doctor_profiles ALTER COLUMN name DROP NOT NULL;
    EXECUTE 'UPDATE doctor_profiles SET full_name = name WHERE (full_name IS NULL OR full_name = '''') AND name IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'reg_number') THEN
    ALTER TABLE doctor_profiles ALTER COLUMN reg_number DROP NOT NULL;
    EXECUTE 'UPDATE doctor_profiles SET registration_number = reg_number WHERE registration_number IS NULL AND reg_number IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'user_id') THEN
    ALTER TABLE doctor_profiles ALTER COLUMN user_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'verified') THEN
    EXECUTE 'UPDATE doctor_profiles SET verification_status = ''APPROVED'', approved_at = COALESCE(approved_at, created_at) WHERE verified = TRUE AND verification_status = ''NOT_SUBMITTED''';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'qualification') THEN
    EXECUTE 'UPDATE doctor_profiles SET qualifications = qualification WHERE (qualifications IS NULL OR qualifications = '''') AND qualification IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'clinic_name') THEN
    EXECUTE 'UPDATE doctor_profiles SET hospital = clinic_name WHERE (hospital IS NULL OR hospital = '''') AND clinic_name IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'fee') THEN
    EXECUTE 'UPDATE doctor_profiles SET consultation_fee = fee WHERE consultation_fee = 0 AND fee IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'experience') THEN
    EXECUTE 'UPDATE doctor_profiles SET experience_years = COALESCE(NULLIF(regexp_replace(experience, ''[^0-9]'', '''', ''g''), '''')::int, 0) WHERE experience_years = 0 AND experience IS NOT NULL AND regexp_replace(experience, ''[^0-9]'', '''', ''g'') <> ''''';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'doctor_profiles' AND column_name = 'profile_image') THEN
    EXECUTE 'UPDATE doctor_profiles SET avatar_url = profile_image WHERE avatar_url IS NULL AND profile_image IS NOT NULL';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_doctor_profiles_registration_number
    ON doctor_profiles(registration_number) WHERE registration_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_doctor_profiles_user_id ON doctor_profiles(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_doctor_profiles_status ON doctor_profiles(verification_status);
CREATE INDEX IF NOT EXISTS idx_doctor_profiles_specialization ON doctor_profiles(specialization);
CREATE INDEX IF NOT EXISTS idx_doctor_profiles_full_name ON doctor_profiles(full_name);
CREATE INDEX IF NOT EXISTS idx_doctor_profiles_city ON doctor_profiles(city);

CREATE TABLE IF NOT EXISTS doctor_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    label VARCHAR(200) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_url TEXT,
    file_type VARCHAR(100),
    file_size_bytes BIGINT,
    status VARCHAR(30) NOT NULL DEFAULT 'Submitted'
        CHECK (status IN ('Submitted','Requested','Approved','Rejected')),
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by UUID,
    verified_at TIMESTAMPTZ,
    remarks TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_doctor_documents_doctor ON doctor_documents(doctor_id);

CREATE TABLE IF NOT EXISTS doctor_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    day_of_week VARCHAR(20) NOT NULL,
    start_time VARCHAR(10) NOT NULL,
    end_time VARCHAR(10) NOT NULL,
    break_start VARCHAR(10),
    break_end VARCHAR(10),
    mode VARCHAR(30) NOT NULL DEFAULT 'Video',
    slot_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_availability_end_after_start CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_doctor_availability_doctor ON doctor_availability(doctor_id, day_of_week);
-- Upgrade legacy initial_schema doctor_availability (smallint day, time columns, unique per day) in place.
ALTER TABLE doctor_availability ADD COLUMN IF NOT EXISTS break_start VARCHAR(10);
ALTER TABLE doctor_availability ADD COLUMN IF NOT EXISTS break_end VARCHAR(10);
ALTER TABLE doctor_availability ADD COLUMN IF NOT EXISTS slot_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE doctor_availability ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'doctor_availability'::regclass
       AND (
         (contype = 'c' AND (
            pg_get_constraintdef(oid) LIKE '%day_of_week%'
            OR pg_get_constraintdef(oid) LIKE '%mode%'
            OR pg_get_constraintdef(oid) LIKE '%consultation_duration%'
            OR pg_get_constraintdef(oid) LIKE '%end_time%'
         ))
         OR (contype = 'u' AND pg_get_constraintdef(oid) LIKE '%day_of_week%')
       )
  LOOP
    EXECUTE format('ALTER TABLE doctor_availability DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'doctor_availability' AND column_name = 'day_of_week'
      AND data_type IN ('smallint','integer','bigint')
  ) THEN
    ALTER TABLE doctor_availability ALTER COLUMN day_of_week TYPE VARCHAR(20)
      USING (CASE day_of_week
        WHEN 0 THEN 'Monday' WHEN 1 THEN 'Tuesday' WHEN 2 THEN 'Wednesday'
        WHEN 3 THEN 'Thursday' WHEN 4 THEN 'Friday' WHEN 5 THEN 'Saturday'
        ELSE 'Sunday' END);
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'doctor_availability' AND column_name = 'start_time' AND data_type LIKE 'time%'
  ) THEN
    ALTER TABLE doctor_availability ALTER COLUMN start_time TYPE VARCHAR(10)
      USING to_char(start_time, 'HH24:MI');
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'doctor_availability' AND column_name = 'end_time' AND data_type LIKE 'time%'
  ) THEN
    ALTER TABLE doctor_availability ALTER COLUMN end_time TYPE VARCHAR(10)
      USING to_char(end_time, 'HH24:MI');
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'doctor_availability' AND column_name = 'consultation_duration'
  ) THEN
    EXECUTE 'UPDATE doctor_availability SET slot_minutes = consultation_duration WHERE consultation_duration BETWEEN 5 AND 240 AND slot_minutes = 30';
  END IF;
  EXECUTE 'UPDATE doctor_availability SET mode = CASE lower(mode)
    WHEN ''video'' THEN ''Video'' WHEN ''chat'' THEN ''Chat'' WHEN ''in-clinic'' THEN ''In-Clinic''
    WHEN ''both'' THEN ''Video'' ELSE mode END WHERE mode IS NOT NULL';
  BEGIN
    ALTER TABLE doctor_availability ADD CONSTRAINT chk_availability_end_after_start CHECK (end_time > start_time);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

CREATE TABLE IF NOT EXISTS doctor_leaves (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    leave_date DATE NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (doctor_id, leave_date)
);
CREATE INDEX IF NOT EXISTS idx_doctor_leaves_doctor_date ON doctor_leaves(doctor_id, leave_date);

CREATE TABLE IF NOT EXISTS doctor_settings (
    doctor_id UUID PRIMARY KEY REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    sms_notifications BOOLEAN NOT NULL DEFAULT FALSE,
    push_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    appointment_reminders BOOLEAN NOT NULL DEFAULT TRUE,
    auto_accept_appointments BOOLEAN NOT NULL DEFAULT FALSE,
    default_mode VARCHAR(30) NOT NULL DEFAULT 'Video',
    slot_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_duration_minutes BETWEEN 10 AND 120),
    buffer_minutes INTEGER NOT NULL DEFAULT 5 CHECK (buffer_minutes BETWEEN 0 AND 60),
    share_profile_publicly BOOLEAN NOT NULL DEFAULT TRUE,
    allow_patient_reports BOOLEAN NOT NULL DEFAULT TRUE,
    show_fee BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS doctor_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    previous_status VARCHAR(40),
    new_status VARCHAR(40) NOT NULL,
    changed_by UUID,
    changed_by_name VARCHAR(200),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_doctor_status_history_doctor ON doctor_status_history(doctor_id, created_at DESC);

-- =============================================================================
-- PATIENT CARE: RELATIONSHIPS, APPOINTMENTS, CONSULTATIONS, PRESCRIPTIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS doctor_patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    patient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    authorization_status VARCHAR(30) NOT NULL DEFAULT 'AUTHORIZED'
        CHECK (authorization_status IN ('AUTHORIZED','LIMITED','DENIED','PENDING')),
    authorization_note TEXT,
    authorized_at TIMESTAMPTZ,
    last_visit_at TIMESTAMPTZ,
    total_visits INTEGER NOT NULL DEFAULT 0,
    primary_concern TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (doctor_id, patient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_doctor_patients_doctor ON doctor_patients(doctor_id);
CREATE INDEX IF NOT EXISTS idx_doctor_patients_patient ON doctor_patients(patient_user_id);

CREATE TABLE IF NOT EXISTS patient_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note_date DATE NOT NULL DEFAULT CURRENT_DATE,
    note_text TEXT NOT NULL,
    author VARCHAR(200) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_patient_notes_doctor_patient ON patient_notes(doctor_id, patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference VARCHAR(60) UNIQUE NOT NULL DEFAULT ('APT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE RESTRICT,
    appointment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    time_slot VARCHAR(40) NOT NULL DEFAULT '',
    appointment_time TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    mode VARCHAR(30) NOT NULL DEFAULT 'Video',
    consultation_type VARCHAR(50) NOT NULL DEFAULT 'Video',
    reason TEXT,
    status VARCHAR(40) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED','REJECTED','CANCELLED','COMPLETED','NO_SHOW')),
    fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    payment_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    meeting_link TEXT,
    meeting_url TEXT,
    notes TEXT,
    rejection_reason TEXT,
    rejected_at TIMESTAMPTZ,
    reschedule_note TEXT,
    proposed_date DATE,
    proposed_time VARCHAR(40),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Legacy initial_schema appointments compatibility columns.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS doctor_id UUID;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS consultation_type VARCHAR(50) NOT NULL DEFAULT 'Video';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS appointment_time TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reference VARCHAR(60);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS appointment_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS time_slot VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS mode VARCHAR(30) NOT NULL DEFAULT 'Video';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS fee NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) NOT NULL DEFAULT 'PENDING';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS meeting_link TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reschedule_note TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS proposed_date DATE;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS proposed_time VARCHAR(40);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
-- Normalize legacy appointments and constraints before adding canonical constraints/indexes.
-- The legacy status-transition trigger rejects canonical transitions (e.g. CONFIRMED -> COMPLETED);
-- the service enforces transitions and row locks at the application layer.
DROP TRIGGER IF EXISTS trg_appointments_transition ON appointments;
DO $$
DECLARE c RECORD;
BEGIN
  -- Remove legacy status/mode CHECK constraints that reject the canonical values.
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'appointments'::regclass AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%status%' OR pg_get_constraintdef(oid) LIKE '%mode%')
  LOOP
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT %I', c.conname);
  END LOOP;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'patient_user_id') THEN
    ALTER TABLE appointments ALTER COLUMN patient_user_id DROP NOT NULL;
    EXECUTE 'UPDATE appointments SET user_id = patient_user_id WHERE user_id IS NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'doctor_profile_id') THEN
    ALTER TABLE appointments ALTER COLUMN doctor_profile_id DROP NOT NULL;
    EXECUTE 'UPDATE appointments SET doctor_id = doctor_profile_id WHERE doctor_id IS NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'date') THEN
    ALTER TABLE appointments ALTER COLUMN "date" DROP NOT NULL;
    EXECUTE 'UPDATE appointments SET appointment_date = "date" WHERE "date" IS NOT NULL';
    EXECUTE 'UPDATE appointments SET appointment_time = "date"::timestamp AT TIME ZONE ''UTC'' WHERE appointment_time IS NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'time') THEN
    ALTER TABLE appointments ALTER COLUMN "time" DROP NOT NULL;
    EXECUTE 'UPDATE appointments SET time_slot = "time" WHERE "time" IS NOT NULL AND (time_slot IS NULL OR time_slot = '''')';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'status') THEN
    ALTER TABLE appointments ALTER COLUMN status DROP NOT NULL;
    ALTER TABLE appointments ALTER COLUMN status SET DEFAULT 'PENDING';
    EXECUTE 'UPDATE appointments SET status = CASE status
      WHEN ''Booked'' THEN ''CONFIRMED''
      WHEN ''RESCHEDULED'' THEN ''RESCHEDULE_REQUESTED''
      WHEN ''IN_PROGRESS'' THEN ''CONFIRMED''
      ELSE status END
      WHERE status IN (''Booked'',''RESCHEDULED'',''IN_PROGRESS'')';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'mode') THEN
    EXECUTE 'UPDATE appointments SET mode = CASE lower(mode)
      WHEN ''video'' THEN ''Video'' WHEN ''chat'' THEN ''Chat'' WHEN ''in-clinic'' THEN ''In-Clinic''
      ELSE mode END WHERE mode IS NOT NULL';
  END IF;
  EXECUTE 'UPDATE appointments SET reference = ''APT-'' || upper(substr(replace(id::text, ''-'', ''''), 1, 16)) WHERE reference IS NULL';
  EXECUTE 'UPDATE appointments SET requested_at = created_at WHERE requested_at IS NULL';
  -- Resolve duplicate legacy active slots so the canonical unique index can be created.
  EXECUTE 'WITH ranked AS (
      SELECT id, row_number() OVER (
        PARTITION BY doctor_id, appointment_date, time_slot
        ORDER BY created_at NULLS LAST, id
      ) AS rn
      FROM appointments
      WHERE doctor_id IS NOT NULL AND status NOT IN (''CANCELLED'',''REJECTED'',''NO_SHOW'')
    )
    UPDATE appointments a
       SET status = ''CANCELLED'',
           cancellation_reason = COALESCE(a.cancellation_reason, ''Duplicate legacy slot cleaned during migration''),
           cancelled_at = COALESCE(a.cancelled_at, NOW())
      FROM ranked r
     WHERE a.id = r.id AND r.rn > 1';
  BEGIN
    ALTER TABLE appointments ADD CONSTRAINT appointments_status_check
      CHECK (status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED','REJECTED','CANCELLED','COMPLETED','NO_SHOW'));
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_appointments_reference ON appointments(reference);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_date ON appointments(user_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date ON appointments(doctor_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_status ON appointments(doctor_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_appointment_slot
    ON appointments(doctor_id, appointment_date, time_slot)
    WHERE status NOT IN ('CANCELLED', 'REJECTED', 'NO_SHOW');

CREATE TABLE IF NOT EXISTS consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference VARCHAR(60) UNIQUE NOT NULL DEFAULT ('CON-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
    appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    appointment_ref VARCHAR(60),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consultation_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    mode VARCHAR(30) NOT NULL DEFAULT 'Video',
    summary TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    follow_up VARCHAR(255) NOT NULL DEFAULT '',
    prescription_id UUID,
    prescription_ref VARCHAR(60),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE consultations ADD COLUMN IF NOT EXISTS prescription_id UUID;
CREATE INDEX IF NOT EXISTS idx_consultations_doctor_date ON consultations(doctor_id, consultation_date DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_patient_date ON consultations(patient_id, consultation_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_consultations_appointment ON consultations(appointment_id) WHERE appointment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS prescriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference VARCHAR(60) UNIQUE NOT NULL DEFAULT ('RX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
    doctor_id UUID NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consultation_id UUID REFERENCES consultations(id) ON DELETE SET NULL,
    consultation_ref VARCHAR(60),
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    diagnosis TEXT NOT NULL DEFAULT '',
    advice TEXT NOT NULL DEFAULT '',
    follow_up VARCHAR(255) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','COMPLETED')),
    notes TEXT,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_prescriptions_doctor ON prescriptions(doctor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON prescriptions(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_status ON prescriptions(doctor_id, status);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'consultations'::regclass AND conname = 'fk_consultations_prescription'
  ) THEN
    ALTER TABLE consultations
      ADD CONSTRAINT fk_consultations_prescription
      FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS prescription_medicines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL CHECK (length(trim(name)) > 0),
    dosage VARCHAR(120) NOT NULL CHECK (length(trim(dosage)) > 0),
    frequency VARCHAR(120) NOT NULL DEFAULT '',
    duration VARCHAR(120) NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_prescription_medicines_prescription ON prescription_medicines(prescription_id);

-- =============================================================================
-- NUTRITIONIST PROFILE, VERIFICATION & PATIENTS
-- =============================================================================

CREATE TABLE IF NOT EXISTS nutritionist_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name VARCHAR(200) NOT NULL DEFAULT '',
    email VARCHAR(255),
    mobile VARCHAR(30),
    avatar_url TEXT,
    specialization VARCHAR(200) NOT NULL DEFAULT '',
    qualifications VARCHAR(255) NOT NULL DEFAULT '',
    certifications TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    registration_number VARCHAR(100) UNIQUE NOT NULL,
    experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
    clinic VARCHAR(255) NOT NULL DEFAULT '',
    city VARCHAR(100) NOT NULL DEFAULT '',
    state VARCHAR(100) NOT NULL DEFAULT '',
    languages TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    bio TEXT NOT NULL DEFAULT '',
    availability JSONB NOT NULL DEFAULT to_jsonb(''::text),
    notification_preferences JSONB NOT NULL DEFAULT '{"newAssignments":true,"consultations":true,"planReviews":true,"progressUpdates":true,"announcements":true}'::JSONB,
    verification_status VARCHAR(40) NOT NULL DEFAULT 'NOT_SUBMITTED'
        CHECK (verification_status IN ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','APPROVED','REJECTED','ADDITIONAL_DOCUMENTS','SUSPENDED','INACTIVE')),
    verification_remarks TEXT,
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID,
    approved_at TIMESTAMPTZ,
    admin_notes TEXT,
    admin_notes_updated_by UUID,
    admin_notes_updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE nutritionist_profiles ADD COLUMN IF NOT EXISTS availability JSONB NOT NULL DEFAULT to_jsonb(''::text);
ALTER TABLE nutritionist_profiles ADD COLUMN IF NOT EXISTS notification_preferences JSONB NOT NULL DEFAULT '{"newAssignments":true,"consultations":true,"planReviews":true,"progressUpdates":true,"announcements":true}'::JSONB;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'nutritionist_profiles'
      AND column_name = 'availability' AND data_type <> 'jsonb'
  ) THEN
    ALTER TABLE nutritionist_profiles ALTER COLUMN availability DROP DEFAULT;
    ALTER TABLE nutritionist_profiles ALTER COLUMN availability TYPE JSONB
      USING to_jsonb(COALESCE(availability::text, ''));
    ALTER TABLE nutritionist_profiles ALTER COLUMN availability SET DEFAULT to_jsonb(''::text);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_nutritionist_profiles_status ON nutritionist_profiles(verification_status);
CREATE INDEX IF NOT EXISTS idx_nutritionist_profiles_specialization ON nutritionist_profiles(specialization);
CREATE INDEX IF NOT EXISTS idx_nutritionist_profiles_full_name ON nutritionist_profiles(full_name);

CREATE TABLE IF NOT EXISTS nutritionist_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nutritionist_id UUID NOT NULL REFERENCES nutritionist_profiles(id) ON DELETE CASCADE,
    label VARCHAR(200) NOT NULL,
    name VARCHAR(255) NOT NULL DEFAULT '',
    type VARCHAR(100) NOT NULL DEFAULT '',
    file_name VARCHAR(255) NOT NULL DEFAULT '',
    file_url TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'Submitted'
        CHECK (status IN ('Submitted','Requested','Approved','Rejected')),
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by UUID,
    verified_at TIMESTAMPTZ,
    remarks TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nutritionist_documents_nutritionist ON nutritionist_documents(nutritionist_id);

CREATE TABLE IF NOT EXISTS nutritionist_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nutritionist_id UUID NOT NULL REFERENCES nutritionist_profiles(id) ON DELETE CASCADE,
    previous_status VARCHAR(40),
    new_status VARCHAR(40) NOT NULL,
    changed_by UUID,
    changed_by_name VARCHAR(200),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nutritionist_status_history_nutritionist ON nutritionist_status_history(nutritionist_id, created_at DESC);

CREATE TABLE IF NOT EXISTS nutritionist_patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nutritionist_id UUID NOT NULL REFERENCES nutritionist_profiles(id) ON DELETE CASCADE,
    patient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reference_id VARCHAR(60) UNIQUE NOT NULL DEFAULT ('NV-PT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
    assigned_date DATE NOT NULL DEFAULT CURRENT_DATE,
    access_level VARCHAR(30) NOT NULL DEFAULT 'Full access'
        CHECK (access_level IN ('Full access','Limited access','Consent pending')),
    authorized_fields TEXT[] NOT NULL DEFAULT ARRAY['profile','dietary_profile','diet_plans','nutrition_logs','progress','consultations']::TEXT[],
    plan_status VARCHAR(30) NOT NULL DEFAULT 'No plan',
    progress_status VARCHAR(30) NOT NULL DEFAULT 'On Track'
        CHECK (progress_status IN ('Excellent','On Track','Needs Attention','At Risk')),
    primary_goal VARCHAR(100) NOT NULL DEFAULT 'Healthy Eating',
    restrictions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    next_consultation_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (nutritionist_id, patient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_nutritionist_patients_nutritionist ON nutritionist_patients(nutritionist_id);
CREATE INDEX IF NOT EXISTS idx_nutritionist_patients_patient ON nutritionist_patients(patient_user_id);

-- =============================================================================
-- NUTRITION: DIETARY PROFILES, PLANS, MEALS, AI PLAN REVIEWS
-- =============================================================================

CREATE TABLE IF NOT EXISTS dietary_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nutritionist_id UUID REFERENCES nutritionist_profiles(id) ON DELETE SET NULL,
    height_cm NUMERIC(6,2) NOT NULL DEFAULT 0,
    weight_kg NUMERIC(6,2) NOT NULL DEFAULT 0,
    activity_level VARCHAR(40) NOT NULL DEFAULT 'Moderately active',
    allergies TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    intolerances TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    dislikes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    restrictions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    preferred_cuisines TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    meal_timings JSONB NOT NULL DEFAULT '{"breakfast":"08:00","lunch":"13:00","dinner":"19:30"}'::JSONB,
    water_intake_litres NUMERIC(5,2) NOT NULL DEFAULT 2.5,
    goals TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    health_conditions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    clinician_restrictions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_dietary_profiles_nutritionist ON dietary_profiles(nutritionist_id);

CREATE TABLE IF NOT EXISTS nutritionist_diet_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(60) UNIQUE NOT NULL DEFAULT ('PLAN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
    nutritionist_id UUID NOT NULL REFERENCES nutritionist_profiles(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    goal VARCHAR(100) NOT NULL DEFAULT 'Balanced Nutrition',
    status VARCHAR(20) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Active','Completed','Archived')),
    preferences TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    daily_targets JSONB NOT NULL DEFAULT '{"calories":2000,"protein":120,"carbs":250,"fat":60,"fibre":30,"waterLitres":2.5}'::JSONB,
    meal_timings JSONB NOT NULL DEFAULT '{"breakfast":"08:00","midMorning":"11:00","lunch":"13:00","eveningSnack":"17:00","dinner":"19:30"}'::JSONB,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nutritionist_diet_plans_patient ON nutritionist_diet_plans(patient_id, status);
CREATE INDEX IF NOT EXISTS idx_nutritionist_diet_plans_nutritionist ON nutritionist_diet_plans(nutritionist_id, created_at DESC);

CREATE TABLE IF NOT EXISTS nutritionist_diet_plan_meals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    diet_plan_id UUID NOT NULL REFERENCES nutritionist_diet_plans(id) ON DELETE CASCADE,
    meal_slot VARCHAR(20) NOT NULL
        CHECK (meal_slot IN ('breakfast','midMorning','lunch','eveningSnack','dinner','additional')),
    food_name VARCHAR(200) NOT NULL,
    quantity VARCHAR(60) NOT NULL DEFAULT '',
    serving_size VARCHAR(60) NOT NULL DEFAULT '',
    calories NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (calories >= 0),
    protein NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (protein >= 0),
    carbs NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    fat NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fat >= 0),
    fibre NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fibre >= 0),
    vitamins TEXT NOT NULL DEFAULT '',
    minerals TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_diet_plan_meals_plan_slot ON nutritionist_diet_plan_meals(diet_plan_id, meal_slot, display_order);

CREATE TABLE IF NOT EXISTS ai_generated_plan_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(60) UNIQUE NOT NULL DEFAULT ('AI-PLAN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nutritionist_id UUID REFERENCES nutritionist_profiles(id) ON DELETE SET NULL,
    goal VARCHAR(100) NOT NULL DEFAULT 'Balanced Nutrition',
    status VARCHAR(30) NOT NULL DEFAULT 'AI Generated'
        CHECK (status IN ('AI Generated','Pending Review','Changes Required','Approved','Rejected','Shared with Patient')),
    model VARCHAR(120) NOT NULL DEFAULT 'deterministic-nutrition-engine',
    confidence NUMERIC(5,2) NOT NULL DEFAULT 85,
    explanation TEXT NOT NULL DEFAULT '',
    recommendations JSONB NOT NULL DEFAULT '[]'::JSONB,
    daily_targets JSONB NOT NULL DEFAULT '{"calories":2000,"protein":120,"carbs":250,"fat":60,"fibre":30,"waterLitres":2.5}'::JSONB,
    meals JSONB NOT NULL DEFAULT '{}'::JSONB,
    comments TEXT NOT NULL DEFAULT '',
    generated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_plan_reviews_status ON ai_generated_plan_reviews(status, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_plan_reviews_nutritionist ON ai_generated_plan_reviews(nutritionist_id);
CREATE INDEX IF NOT EXISTS idx_ai_plan_reviews_patient ON ai_generated_plan_reviews(patient_id);

-- =============================================================================
-- FOOD, RECIPES, TRACKING & CONSULTATIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS foods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    sanskrit_name VARCHAR(200),
    image_url TEXT,
    category VARCHAR(80) NOT NULL DEFAULT 'Fruits',
    serving_size VARCHAR(80) NOT NULL DEFAULT '100g',
    calories NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (calories >= 0),
    protein NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (protein >= 0),
    carbs NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    fat NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (fat >= 0),
    fibre NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (fibre >= 0),
    vitamins TEXT NOT NULL DEFAULT '',
    minerals TEXT NOT NULL DEFAULT '',
    ayurvedic_properties JSONB,
    nutritional_facts JSONB,
    therapeutic_uses TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    related_recipes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_foods_name ON foods(lower(name));
CREATE INDEX IF NOT EXISTS idx_foods_category ON foods(category);
CREATE INDEX IF NOT EXISTS idx_foods_custom ON foods(is_custom, created_by);

CREATE TABLE IF NOT EXISTS recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    category VARCHAR(100) NOT NULL DEFAULT 'Sattvic Main',
    dietary_preferences TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    calories NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (calories >= 0),
    protein NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (protein >= 0),
    carbs NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    fat NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (fat >= 0),
    fibre NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (fibre >= 0),
    prep_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (prep_time_minutes >= 0),
    cook_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (cook_time_minutes >= 0),
    servings INTEGER NOT NULL DEFAULT 1 CHECK (servings > 0),
    ingredients JSONB NOT NULL DEFAULT '[]'::JSONB,
    steps JSONB NOT NULL DEFAULT '[]'::JSONB,
    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    dosha_affinity TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ayurvedic_benefits TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recipes_name ON recipes(lower(name));
CREATE INDEX IF NOT EXISTS idx_recipes_category ON recipes(category);
CREATE INDEX IF NOT EXISTS idx_recipes_created_by ON recipes(created_by);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'saved_recipes'::regclass AND conname = 'fk_saved_recipes_recipe'
  ) THEN
    ALTER TABLE saved_recipes
      ADD CONSTRAINT fk_saved_recipes_recipe
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS nutrition_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_date DATE NOT NULL DEFAULT CURRENT_DATE,
    meals JSONB NOT NULL DEFAULT '{"breakfast":{"calories":0,"protein":0,"carbs":0,"fat":0,"fibre":0},"lunch":{"calories":0,"protein":0,"carbs":0,"fat":0,"fibre":0},"dinner":{"calories":0,"protein":0,"carbs":0,"fat":0,"fibre":0},"snacks":{"calories":0,"protein":0,"carbs":0,"fat":0,"fibre":0}}'::JSONB,
    water_litres NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (water_litres >= 0),
    vitamins TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    minerals TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (patient_id, log_date)
);
CREATE INDEX IF NOT EXISTS idx_nutrition_logs_patient_date ON nutrition_logs(patient_id, log_date DESC);

CREATE TABLE IF NOT EXISTS progress_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    record_date DATE NOT NULL DEFAULT CURRENT_DATE,
    weight_kg NUMERIC(6,2) NOT NULL DEFAULT 0,
    bmi NUMERIC(5,2) NOT NULL DEFAULT 0,
    calories NUMERIC(10,2) NOT NULL DEFAULT 0,
    target_calories NUMERIC(10,2) NOT NULL DEFAULT 0,
    adherence NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (adherence >= 0 AND adherence <= 100),
    water_litres NUMERIC(5,2) NOT NULL DEFAULT 0,
    goal_completion NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (goal_completion >= 0 AND goal_completion <= 100),
    note TEXT,
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_progress_records_patient_date ON progress_records(patient_id, record_date DESC);

CREATE TABLE IF NOT EXISTS nutritionist_consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nutritionist_id UUID NOT NULL REFERENCES nutritionist_profiles(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consultation_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    type VARCHAR(30) NOT NULL DEFAULT 'Video' CHECK (type IN ('Video','In-person','Phone','Chat')),
    goals TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    summary TEXT NOT NULL DEFAULT '',
    recommended_plan TEXT NOT NULL DEFAULT '',
    follow_up_date DATE,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nutritionist_consultations_nutritionist ON nutritionist_consultations(nutritionist_id, consultation_date DESC);
CREATE INDEX IF NOT EXISTS idx_nutritionist_consultations_patient ON nutritionist_consultations(patient_id, consultation_date DESC);

-- =============================================================================
-- UPDATED_AT TRIGGERS
-- =============================================================================

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'diet_plans','medical_reports','report_access_grants','doctor_profiles','doctor_documents',
    'doctor_availability','doctor_settings','doctor_patients','patient_notes','appointments',
    'consultations','prescriptions','prescription_medicines','nutritionist_profiles',
    'nutritionist_documents','nutritionist_patients','dietary_profiles','nutritionist_diet_plans',
    'nutritionist_diet_plan_meals','ai_generated_plan_reviews','foods','recipes','nutrition_logs',
    'progress_records','nutritionist_consultations'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = tbl AND column_name = 'updated_at'
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I', tbl, tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;

-- =============================================================================
-- ROLLBACK (manual):
--   DROP TABLE IF EXISTS nutritionist_consultations, progress_records, nutrition_logs,
--     recipes, foods, ai_generated_plan_reviews, nutritionist_diet_plan_meals,
--     nutritionist_diet_plans, dietary_profiles, nutritionist_patients,
--     nutritionist_status_history, nutritionist_documents, nutritionist_profiles,
--     prescription_medicines, prescriptions, consultations, patient_notes,
--     doctor_patients, doctor_status_history, doctor_settings, doctor_leaves,
--     doctor_availability, doctor_documents, doctor_profiles, appointments,
--     report_access_logs, report_access_grants, medical_reports, saved_recipes,
--     diet_plans, ai_requests CASCADE;
--   NOTE: On databases that also ran initial_schema.sql, dropping shared legacy
--   tables affects other modules; prefer schema restore in production.
-- =============================================================================

-- ===== 004_platform_ops.sql =====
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

