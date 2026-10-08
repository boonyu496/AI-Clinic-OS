-- ACI-0311 R2: apply only with capture traffic paused and clients refreshed.
-- Keep 0074 and append-only audits. Clinical facts and encrypted audio are untouched.
ALTER TABLE clinical_scribe_capture_device
  ADD COLUMN binding_version INTEGER NOT NULL DEFAULT 0 CHECK (binding_version >= 0);
-- Historical labels have no proven server-side masking provenance. Remove them.
UPDATE clinical_scribe_capture_device SET active_patient_label = NULL,
  binding_version = CASE WHEN active_encounter_id IS NOT NULL THEN 1 ELSE 0 END;
-- Legacy switched runs must not replay an old START after upgrade.
UPDATE clinical_scribe_capture_run AS run SET failure_code='CAPTURE_ENCOUNTER_CHANGED', command_action=NULL
FROM clinical_scribe_capture_device AS device
WHERE run.device_id=device.id AND run.tenant_id=device.tenant_id AND run.clinic_id=device.clinic_id
  AND run.doctor_id=device.doctor_id AND run.state='INTERRUPTED'
  AND run.failure_code='CAPTURE_COMMAND_TIMEOUT' AND device.active_encounter_id IS NOT NULL
  AND run.encounter_id <> device.active_encounter_id;
DROP INDEX clinical_scribe_one_active_capture_run_per_doctor_idx;
CREATE UNIQUE INDEX clinical_scribe_one_active_capture_run_per_doctor_idx
 ON clinical_scribe_capture_run (tenant_id,clinic_id,doctor_id)
 WHERE state NOT IN ('DRAFT_READY','FAILED','CONSENT_WITHDRAWN')
   AND failure_code IS DISTINCT FROM 'CAPTURE_ENCOUNTER_CHANGED';
-- Rollback: stop capture traffic; preserve this schema and terminal interruption markers.
-- Application rollback must disable remote capture. An old binary cannot safely resume
-- superseded runs; do not recreate the old index while multiple historical runs exist.
