ALTER TABLE clinical_access_audit_event
  ADD COLUMN IF NOT EXISTS encounter_id VARCHAR(128);

CREATE INDEX IF NOT EXISTS clinical_access_audit_encounter_idx
  ON clinical_access_audit_event (
    tenant_id,
    clinic_id,
    encounter_id,
    created_at DESC
  );

ALTER TABLE clinical_write_intent
  ADD COLUMN IF NOT EXISTS previous_version VARCHAR(64),
  ADD COLUMN IF NOT EXISTS previous_resource_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS reason_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS reason_text_hash CHAR(64);

ALTER TABLE clinical_write_audit_event
  ADD COLUMN IF NOT EXISTS previous_version VARCHAR(64),
  ADD COLUMN IF NOT EXISTS previous_resource_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS reason_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS reason_text_hash CHAR(64);

-- Rollback before shared-environment acceptance only:
-- ALTER TABLE clinical_write_audit_event DROP COLUMN IF EXISTS reason_text_hash, DROP COLUMN IF EXISTS reason_code, DROP COLUMN IF EXISTS previous_resource_hash, DROP COLUMN IF EXISTS previous_version;
-- ALTER TABLE clinical_write_intent DROP COLUMN IF EXISTS reason_text_hash, DROP COLUMN IF EXISTS reason_code, DROP COLUMN IF EXISTS previous_resource_hash, DROP COLUMN IF EXISTS previous_version;
-- DROP INDEX IF EXISTS clinical_access_audit_encounter_idx;
-- ALTER TABLE clinical_access_audit_event DROP COLUMN IF EXISTS encounter_id;
