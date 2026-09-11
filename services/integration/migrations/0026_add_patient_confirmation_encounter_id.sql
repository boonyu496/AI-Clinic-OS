-- ACI-0172 data impact: add optional encounter_id so the doctor workspace
-- can display that this Encounter was created after a server-side human
-- confirmation receipt. This is still a workflow gate, not a Patient
-- clinical fact. No demographics, FHIR JSON, or raw idempotency keys.
-- Historical rows: encounter_id stays NULL; those visits keep not-recorded.
ALTER TABLE patient_confirmation_receipt
  ADD COLUMN encounter_id VARCHAR(128);

CREATE UNIQUE INDEX patient_confirmation_receipt_scope_encounter_idx
  ON patient_confirmation_receipt (tenant_id, clinic_id, encounter_id)
  WHERE encounter_id IS NOT NULL;

-- Rollback before shared-environment acceptance only:
-- DROP INDEX patient_confirmation_receipt_scope_encounter_idx;
-- ALTER TABLE patient_confirmation_receipt DROP COLUMN encounter_id;
