-- ACI-0199 T-02: clinic-admin custody for domestic ASR/LLM wrapping
-- ciphertext and durable approved consent materials. No plaintext secrets,
-- no patient audio, no production notice text is seeded.
-- Data impact: new empty tables. Historical rows: none.
-- Rollback: drop the three objects below.

CREATE TABLE clinic_provider_secret (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  secret_kind VARCHAR(64) NOT NULL
    CHECK (secret_kind IN ('ASR_TRANSCRIPTION', 'LLM_NOTE_DRAFT')),
  processing_region VARCHAR(8) NOT NULL CHECK (processing_region = 'CN'),
  secret_ciphertext BYTEA NOT NULL,
  secret_iv BYTEA NOT NULL,
  secret_auth_tag BYTEA NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  actor_id VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, clinic_id, secret_kind)
);

CREATE TABLE clinical_scribe_consent_material (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  material_version VARCHAR(96) NOT NULL,
  display_text TEXT NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status = 'APPROVED'),
  approved_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  actor_id VARCHAR(256) NOT NULL,
  synthetic_test_only BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (tenant_id, clinic_id)
);

CREATE TABLE clinic_scribe_runtime_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  subject_ref VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinic_scribe_runtime_audit_scope_idx
  ON clinic_scribe_runtime_audit_event (tenant_id, clinic_id, created_at DESC);

-- Rollback:
--   DROP TABLE clinic_scribe_runtime_audit_event;
--   DROP TABLE clinical_scribe_consent_material;
--   DROP TABLE clinic_provider_secret;
