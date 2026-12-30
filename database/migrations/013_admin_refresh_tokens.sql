-- Member 1: refresh tokens for admin sessions (A7). Adds columns only, safe to re-run.
ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS admin_refresh_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS previous_refresh_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_admin_refresh ON refresh_tokens(admin_refresh_hash);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_previous_refresh ON refresh_tokens(previous_refresh_hash);
