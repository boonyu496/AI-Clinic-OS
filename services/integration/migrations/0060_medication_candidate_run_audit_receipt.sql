-- ACI-0241 / 31-plan R1: persist L4 candidate runs, append-only audit, and
-- apply operation receipts. Not a second chart or recommendation database.
-- Rollback before shared-environment acceptance:
--   DROP TABLE IF EXISTS medication_candidate_apply_receipt;
--   DROP TABLE IF EXISTS medication_candidate_audit;
--   DROP TABLE IF EXISTS medication_candidate_run;

CREATE TABLE medication_candidate_run (
  run_id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  candidates_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX medication_candidate_run_scope_idx
  ON medication_candidate_run (tenant_id, clinic_id, encounter_id, created_at DESC);

CREATE TABLE medication_candidate_audit (
  id UUID PRIMARY KEY,
  event VARCHAR(64) NOT NULL
    CHECK (event IN (
      'L4_MEDICATION_CANDIDATE_GENERATED',
      'L4_MEDICATION_CANDIDATE_APPLIED'
    )),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(64) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX medication_candidate_audit_scope_idx
  ON medication_candidate_audit (tenant_id, clinic_id, encounter_id, created_at DESC);

CREATE TABLE medication_candidate_apply_receipt (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('SUCCEEDED', 'OUTCOME_UNKNOWN')),
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  candidate_id VARCHAR(128) NOT NULL,
  draft_id UUID,
  draft_version INTEGER,
  response_json JSONB,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, actor_id, idempotency_key)
);

CREATE INDEX medication_candidate_apply_receipt_encounter_idx
  ON medication_candidate_apply_receipt (
    tenant_id,
    clinic_id,
    encounter_id,
    created_at DESC
  );
