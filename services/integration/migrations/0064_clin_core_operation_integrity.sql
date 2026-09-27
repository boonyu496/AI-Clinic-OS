-- ACI-0285: scope + operation-key uniqueness. No rows deleted or rewritten.
-- Historical duplicates: unique-index creation fails; reconcile under human
-- clinical/audit review before reapplying. Never silently choose a receipt.
CREATE UNIQUE INDEX patient_confirmation_encounter_operation_unique
  ON patient_confirmation_receipt (tenant_id, clinic_id, encounter_idempotency_key_hash)
  WHERE encounter_idempotency_key_hash IS NOT NULL;
-- Separate append-only reconciliation events preserve the original audit's
-- deduplication contract. Only IDs/hashes, no demographics or FHIR JSON.
CREATE TABLE patient_confirmation_reconciliation_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  confirmation_id UUID,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  result VARCHAR(32) NOT NULL CHECK (result IN ('FOUND', 'ABSENT')),
  encounter_id VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (event_type = 'PATIENT_CONFIRMATION_RECONCILED' OR (result = 'FOUND') = (encounter_id IS NOT NULL)),
  CHECK (result <> 'FOUND' OR confirmation_id IS NOT NULL)
);
CREATE INDEX patient_confirmation_reconciliation_scope_idx
  ON patient_confirmation_reconciliation_audit_event (tenant_id, clinic_id, patient_id, created_at DESC);
-- Rollback before shared acceptance: DROP this new table only if empty.
-- If audit rows exist, retain them and disable new endpoint through rollback
-- of application code; do not delete audit history. DROP operation index only
-- after application rollback and reviewed duplicate-operation risk assessment.
