-- WP-MVP-04A: AI working-layer artifacts for synthetic-only Provider validation.
-- Data impact: additive Integration working-layer tables only. No FHIR/ERP write path,
-- no change to encounter_note_draft or clinical_audit_event, and no formal clinical record.

CREATE TABLE ai_run (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  doctor_id VARCHAR(128) NOT NULL,
  provider VARCHAR(64) NOT NULL CHECK (provider = 'deepseek'),
  model VARCHAR(128) NOT NULL,
  prompt_version VARCHAR(128) NOT NULL,
  request_hash VARCHAR(128) NOT NULL,
  response_hash VARCHAR(128),
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'TIMEOUT', 'RATE_LIMITED', 'INVALID_OUTPUT')
  ),
  error_code VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(128) NOT NULL,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX ai_run_idempotency_scope_uniq
  ON ai_run (tenant_id, clinic_id, idempotency_key_hash);
CREATE INDEX ai_run_encounter_scope_idx
  ON ai_run (tenant_id, clinic_id, patient_id, encounter_id, created_at DESC);

CREATE TABLE ai_draft (
  id VARCHAR(64) PRIMARY KEY,
  ai_run_id VARCHAR(64) NOT NULL UNIQUE REFERENCES ai_run(id),
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  doctor_id VARCHAR(128) NOT NULL,
  version INTEGER NOT NULL CHECK (version = 1),
  schema_version VARCHAR(128) NOT NULL,
  candidate_json JSONB NOT NULL,
  candidate_hash VARCHAR(128) NOT NULL,
  source VARCHAR(64) NOT NULL CHECK (source = 'DEEPSEEK'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ai_draft_encounter_scope_idx
  ON ai_draft (tenant_id, clinic_id, patient_id, encounter_id, created_at DESC);

CREATE TABLE ai_review_event (
  id VARCHAR(64) PRIMARY KEY,
  ai_draft_id VARCHAR(64) NOT NULL REFERENCES ai_draft(id),
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL CHECK (actor_role = 'DOCTOR'),
  action VARCHAR(32) NOT NULL CHECK (
    action IN ('ACCEPTED', 'MODIFIED', 'REJECTED', 'APPLIED_TO_NOTE_DRAFT')
  ),
  reason_code VARCHAR(100),
  before_hash VARCHAR(128) NOT NULL,
  after_hash VARCHAR(128),
  resulting_note_id VARCHAR(128),
  resulting_note_version INTEGER,
  resulting_note_hash VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX ai_review_terminal_uniq
  ON ai_review_event (ai_draft_id)
  WHERE action IN ('ACCEPTED', 'MODIFIED', 'REJECTED');
CREATE UNIQUE INDEX ai_review_idempotency_scope_uniq
  ON ai_review_event (tenant_id, clinic_id, ai_draft_id, idempotency_key_hash);
CREATE UNIQUE INDEX ai_review_application_uniq
  ON ai_review_event (ai_draft_id)
  WHERE action = 'APPLIED_TO_NOTE_DRAFT';

CREATE TABLE ai_audit_event (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(128) NOT NULL,
  clinic_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128),
  actor_role VARCHAR(32),
  action VARCHAR(64) NOT NULL,
  result VARCHAR(32) NOT NULL,
  ai_run_id VARCHAR(64) REFERENCES ai_run(id),
  ai_draft_id VARCHAR(64) REFERENCES ai_draft(id),
  correlation_id VARCHAR(128) NOT NULL,
  metadata_hash VARCHAR(128),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ai_audit_event_scope_idx
  ON ai_audit_event (tenant_id, clinic_id, patient_id, encounter_id, occurred_at DESC);

-- Rollback: do not drop historical AI working-layer evidence after use. Disable the
-- feature/route and apply only a forward, reviewed corrective migration if required.
