-- ACI-0168 data impact: new empty tenant/clinic-scoped patient
-- confirmation receipt table. This is a short-lived workflow gate, not a
-- Patient clinical fact and not a second identity store. Raw idempotency
-- keys are stored only as SHA-256 hashes. Historical rows: none; table
-- starts empty.
CREATE TABLE patient_confirmation_receipt (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  issue_key_hash CHAR(64) NOT NULL,
  encounter_idempotency_key_hash CHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT patient_confirmation_receipt_issue_unique
    UNIQUE (tenant_id, clinic_id, issue_key_hash)
);

CREATE INDEX patient_confirmation_receipt_scope_patient_idx
  ON patient_confirmation_receipt (tenant_id, clinic_id, patient_id, expires_at DESC);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE patient_confirmation_receipt;
