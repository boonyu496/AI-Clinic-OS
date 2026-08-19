CREATE TABLE diagnosis_draft (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status = 'draft'),
  version INTEGER NOT NULL CHECK (version >= 1),
  author_id VARCHAR(256) NOT NULL,
  display TEXT NOT NULL CHECK (length(trim(display)) > 0),
  code VARCHAR(64),
  coding_system VARCHAR(256),
  comment TEXT,
  content_hash CHAR(64) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  last_correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT diagnosis_draft_scope_encounter_unique
    UNIQUE (tenant_id, clinic_id, encounter_id),
  CONSTRAINT diagnosis_draft_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key_hash),
  CONSTRAINT diagnosis_draft_coding_pair CHECK (
    (code IS NULL AND coding_system IS NULL) OR
    (code IS NOT NULL AND coding_system IS NOT NULL)
  )
);

CREATE INDEX diagnosis_draft_scope_patient_idx
  ON diagnosis_draft (tenant_id, clinic_id, patient_id);

CREATE TABLE diagnosis_draft_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  diagnosis_draft_id UUID NOT NULL REFERENCES diagnosis_draft(id),
  draft_version INTEGER NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  content_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX diagnosis_draft_audit_scope_encounter_idx
  ON diagnosis_draft_audit_event (tenant_id, clinic_id, encounter_id, created_at DESC);
