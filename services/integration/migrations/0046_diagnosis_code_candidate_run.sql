-- L3 diagnosis coding candidates: working-layer evidence only.
-- Data impact: additive Integration tables. No FHIR Condition write path,
-- no change to encounter_note_draft, and no formal clinical record.
-- Reuses ai_run / ai_audit_event for model call hashes; candidate items stay
-- in this table so L1 note drafts are not mixed with coding suggestions.

CREATE TABLE diagnosis_code_candidate_run (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  doctor_id VARCHAR(128) NOT NULL,
  ai_run_id VARCHAR(64) REFERENCES ai_run(id),
  prompt_version VARCHAR(128) NOT NULL,
  request_hash VARCHAR(128) NOT NULL,
  response_hash VARCHAR(128),
  catalog_release_id VARCHAR(64),
  catalog_version_label VARCHAR(128),
  outcome VARCHAR(32) NOT NULL CHECK (
    outcome IN ('READY', 'ABSTAINED', 'UNAVAILABLE', 'FAILED')
  ),
  red_flag BOOLEAN NOT NULL DEFAULT FALSE,
  items_json JSONB NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX diagnosis_code_candidate_run_idempotency_uniq
  ON diagnosis_code_candidate_run (tenant_id, clinic_id, idempotency_key_hash);
CREATE INDEX diagnosis_code_candidate_run_scope_idx
  ON diagnosis_code_candidate_run (
    tenant_id, clinic_id, patient_id, encounter_id, created_at DESC
  );

CREATE TABLE diagnosis_code_candidate_review (
  id VARCHAR(64) PRIMARY KEY,
  run_id VARCHAR(64) NOT NULL REFERENCES diagnosis_code_candidate_run(id),
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  action VARCHAR(32) NOT NULL CHECK (action IN ('ACCEPTED', 'IGNORED')),
  candidate_index INTEGER NOT NULL,
  code_hash VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX diagnosis_code_candidate_review_idempotency_uniq
  ON diagnosis_code_candidate_review (tenant_id, clinic_id, idempotency_key_hash);
CREATE INDEX diagnosis_code_candidate_review_run_idx
  ON diagnosis_code_candidate_review (run_id, created_at DESC);

-- Rollback: do not drop historical AI working-layer evidence after use.
-- Disable the route and apply only a forward, reviewed corrective migration if required.
