-- ACI-0211: platform-owned provider secrets and clinic capability assignment.
-- Old clinic_provider_secret rows are disabled, not deleted. Assignment
-- stores a reference only; plaintext is never copied to a clinic row.
-- Data impact: new empty platform tables; historical clinic_provider_secret
-- rows marked DISABLED and ignored until PLATFORM_ADMIN re-assigns.
-- Rollback: drop the two new tables and the status column.

ALTER TABLE clinic_provider_secret
  ADD COLUMN status VARCHAR(32) NOT NULL DEFAULT 'DISABLED'
  CHECK (status IN ('ACTIVE', 'DISABLED'));

UPDATE clinic_provider_secret SET status = 'DISABLED';

CREATE TABLE platform_provider_secret (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  secret_kind VARCHAR(64) NOT NULL
    CHECK (secret_kind IN ('ASR_TRANSCRIPTION', 'LLM_NOTE_DRAFT')),
  vendor VARCHAR(32) NOT NULL
    CHECK (vendor IN ('IFLYTEK', 'DEEPSEEK', 'OPENAI_COMPATIBLE')),
  display_name VARCHAR(128) NOT NULL,
  processing_region VARCHAR(8) NOT NULL CHECK (processing_region = 'CN'),
  secret_ciphertext BYTEA NOT NULL,
  secret_iv BYTEA NOT NULL,
  secret_auth_tag BYTEA NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  status VARCHAR(32) NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED')),
  actor_id VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, secret_kind)
);

CREATE TABLE clinic_provider_capability (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  secret_kind VARCHAR(64) NOT NULL
    CHECK (secret_kind IN ('ASR_TRANSCRIPTION', 'LLM_NOTE_DRAFT')),
  platform_secret_id UUID NOT NULL REFERENCES platform_provider_secret(id),
  status VARCHAR(32) NOT NULL CHECK (status IN ('AVAILABLE', 'DISABLED')),
  actor_id VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, clinic_id, secret_kind)
);

CREATE INDEX clinic_provider_capability_scope_idx
  ON clinic_provider_capability (tenant_id, clinic_id, secret_kind);

-- Rollback:
--   DROP TABLE clinic_provider_capability;
--   DROP TABLE platform_provider_secret;
--   ALTER TABLE clinic_provider_secret DROP COLUMN status;
