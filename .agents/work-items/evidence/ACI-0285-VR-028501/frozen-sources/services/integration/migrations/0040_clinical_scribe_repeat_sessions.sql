-- Allow more than one clinical scribe session per encounter.
-- Data impact: existing rows keep their audio/transcript; only RECORDING/PAUSED
-- remain unique per tenant/clinic/encounter so a stopped visit can start again
-- after a new consent attestation. Rollback before shared acceptance:
--   DROP INDEX clinical_scribe_open_session_per_encounter_idx;
--   CREATE UNIQUE INDEX clinical_scribe_session_tenant_id_clinic_id_encounter_id_key
--     ON clinical_scribe_session (tenant_id, clinic_id, encounter_id);

ALTER TABLE clinical_scribe_session
  DROP CONSTRAINT IF EXISTS clinical_scribe_session_tenant_id_clinic_id_encounter_id_key;

CREATE UNIQUE INDEX clinical_scribe_open_session_per_encounter_idx
  ON clinical_scribe_session (tenant_id, clinic_id, encounter_id)
  WHERE status IN ('RECORDING', 'PAUSED');
