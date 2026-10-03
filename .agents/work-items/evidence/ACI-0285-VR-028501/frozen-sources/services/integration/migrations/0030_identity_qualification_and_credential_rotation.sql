-- ACI-0198 T-01: allow reviewed REGISTERED_NURSE projections and record
-- credential rotation without storing secret material.
-- Data impact: existing PHYSICIAN rows remain valid. No identity rows are
-- rewritten. Historical CHECK only allowed PHYSICIAN; application code already
-- names REGISTERED_NURSE, so writes of that type failed closed until this
-- migration. Rollback: drop identity_credential_rotation_event, then restore
-- the PHYSICIAN-only CHECK (only safe if no REGISTERED_NURSE rows exist).

ALTER TABLE identity_qualification_projection
  DROP CONSTRAINT identity_qualification_projection_qualification_type_check;

ALTER TABLE identity_qualification_projection
  ADD CONSTRAINT identity_qualification_projection_qualification_type_check
  CHECK (qualification_type IN ('PHYSICIAN', 'REGISTERED_NURSE'));

CREATE TABLE identity_credential_rotation_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  credential_kind VARCHAR(64) NOT NULL
    CHECK (credential_kind IN (
      'MFA_ENCRYPTION_KEY',
      'OIDC_CLIENT_SECRET',
      'POSTGRES_PASSWORD'
    )),
  from_version INTEGER NOT NULL CHECK (from_version >= 0),
  to_version INTEGER NOT NULL CHECK (to_version = from_version + 1),
  actor_id VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX identity_credential_rotation_kind_version_uidx
  ON identity_credential_rotation_event (credential_kind, to_version);

CREATE INDEX identity_credential_rotation_kind_idx
  ON identity_credential_rotation_event (
    credential_kind,
    to_version DESC,
    created_at DESC
  );

-- Rollback:
--   DROP TABLE identity_credential_rotation_event;
--   ALTER TABLE identity_qualification_projection
--     DROP CONSTRAINT identity_qualification_projection_qualification_type_check;
--   ALTER TABLE identity_qualification_projection
--     ADD CONSTRAINT identity_qualification_projection_qualification_type_check
--     CHECK (qualification_type = 'PHYSICIAN');
