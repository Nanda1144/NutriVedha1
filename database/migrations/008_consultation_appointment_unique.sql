CREATE UNIQUE INDEX IF NOT EXISTS uniq_consultations_appointment
    ON consultations(appointment_id)
    WHERE appointment_id IS NOT NULL;
