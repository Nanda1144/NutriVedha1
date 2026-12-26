ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS admin_notes_updated_by UUID;
ALTER TABLE doctor_profiles ADD COLUMN IF NOT EXISTS admin_notes_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_appointments_mode_date ON appointments(mode, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_created_at ON appointments(created_at DESC);
