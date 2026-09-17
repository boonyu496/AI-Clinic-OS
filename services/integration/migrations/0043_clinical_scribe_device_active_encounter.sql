-- ACI-0227: track active encounter and patient label on capture device for real-time mobile display and seamless roaming.
-- Scoped to authenticated doctor session. No long-term clinical narrative is stored.

ALTER TABLE clinical_scribe_capture_device
  ADD COLUMN IF NOT EXISTS active_encounter_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS active_patient_label VARCHAR(128);
