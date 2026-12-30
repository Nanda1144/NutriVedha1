-- Member 1 (U7, U10-U12): status history and deletion requests.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated BOOLEAN NOT NULL DEFAULT FALSE; -- INACTIVE, as opposed to SUSPENDED

CREATE TABLE IF NOT EXISTS user_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_status VARCHAR(20) NOT NULL,
  new_status VARCHAR(20) NOT NULL,
  reason TEXT,
  changed_by UUID, -- an admin, or the user themselves
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_status_history_user ON user_status_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_deletion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_pending_deletion_request ON user_deletion_requests(user_id) WHERE status = 'PENDING';

INSERT INTO user_deletion_requests (user_id, reason, requested_at)
SELECT id, deletion_reason, deletion_requested_at FROM users
 WHERE deletion_requested_at IS NOT NULL AND deleted_at IS NULL
ON CONFLICT DO NOTHING;
