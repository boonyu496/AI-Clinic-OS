CREATE TABLE clinical_scribe_transcript (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  session_id UUID NOT NULL REFERENCES clinical_scribe_session(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  provider VARCHAR(128) NOT NULL,
  model VARCHAR(128) NOT NULL,
  model_version VARCHAR(128) NOT NULL,
  language VARCHAR(32) NOT NULL,
  spans_json JSONB NOT NULL,
  ingest_idempotency_key_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, clinic_id, session_id),
  UNIQUE (tenant_id, clinic_id, ingest_idempotency_key_hash)
);

CREATE TABLE clinical_scribe_working_note_draft (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  session_id UUID NOT NULL REFERENCES clinical_scribe_session(id),
  transcript_id UUID NOT NULL REFERENCES clinical_scribe_transcript(id),
  formal_state VARCHAR(32) NOT NULL CHECK (formal_state = 'DRAFT_AI_GENERATED'),
  draft_only BOOLEAN NOT NULL CHECK (draft_only),
  fields_json JSONB NOT NULL,
  generator_provider VARCHAR(128) NOT NULL,
  generator_model VARCHAR(128) NOT NULL,
  generator_model_version VARCHAR(128) NOT NULL,
  original_transcript_hash CHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  draft_idempotency_key_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, clinic_id, session_id),
  UNIQUE (tenant_id, clinic_id, draft_idempotency_key_hash)
);

CREATE INDEX clinical_scribe_transcript_scope_idx
  ON clinical_scribe_transcript (tenant_id, clinic_id, encounter_id);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE clinical_scribe_working_note_draft;
-- DROP TABLE clinical_scribe_transcript;
