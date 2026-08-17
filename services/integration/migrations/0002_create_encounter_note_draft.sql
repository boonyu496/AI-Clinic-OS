CREATE TABLE encounter_note_draft (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status = 'draft'),
  version INTEGER NOT NULL CHECK (version >= 1),
  author_id VARCHAR(256) NOT NULL,
  subjective TEXT,
  objective TEXT,
  assessment TEXT,
  plan TEXT,
  content_hash CHAR(64) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  last_correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT encounter_note_draft_scope_encounter_unique
    UNIQUE (tenant_id, clinic_id, encounter_id),
  CONSTRAINT encounter_note_draft_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key_hash),
  CONSTRAINT encounter_note_draft_has_content CHECK (
    subjective IS NOT NULL OR objective IS NOT NULL OR assessment IS NOT NULL OR plan IS NOT NULL
  )
);

CREATE INDEX encounter_note_draft_scope_patient_idx
  ON encounter_note_draft (tenant_id, clinic_id, patient_id);

CREATE TABLE clinical_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  note_id UUID NOT NULL REFERENCES encounter_note_draft(id),
  note_version INTEGER NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  content_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinical_audit_event_scope_encounter_idx
  ON clinical_audit_event (tenant_id, clinic_id, encounter_id, created_at DESC);
