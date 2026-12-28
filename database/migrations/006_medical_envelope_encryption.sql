-- ============================================================================
-- NutriVedha Migration 006: Medical report envelope encryption metadata
-- Additive and idempotent. Existing rows keep empty wrapped-key metadata and
-- remain readable through the legacy direct-key decryption fallback.
-- ============================================================================

ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_data_key TEXT NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_key_iv VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS wrapped_key_auth_tag VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS key_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE medical_reports ADD COLUMN IF NOT EXISTS encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM';
