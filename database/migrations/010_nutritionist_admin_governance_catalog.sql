ALTER TABLE nutritionist_profiles ADD COLUMN IF NOT EXISTS admin_notes_updated_by UUID;
ALTER TABLE nutritionist_profiles ADD COLUMN IF NOT EXISTS admin_notes_updated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_recipes_created_by ON recipes(created_by);
