-- ACI-0166 data impact: new empty tenant/clinic-scoped dispense
-- verification table. record_json stores operational verification fields
-- (encounter/patient identifiers, signed-line restatement, selected batch
-- and quantity). It is not a second inventory ledger and is not a clinical
-- note. Historical rows: none; table starts empty.
CREATE TABLE dispense_verification (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  record_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT dispense_verification_scope_encounter_unique
    UNIQUE (tenant_id, clinic_id, encounter_id),
  CONSTRAINT dispense_verification_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key_hash)
);

CREATE INDEX dispense_verification_scope_patient_idx
  ON dispense_verification (tenant_id, clinic_id, patient_id);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE dispense_verification;
