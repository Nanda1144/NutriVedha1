-- Add the dedicated rejection timestamp for doctor appointment request decisions.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
