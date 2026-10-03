-- ACI-0224 platform provisioning registry.
-- Data ownership: Integration owns provisioning/lifecycle metadata only.
-- Existing clinics with identity memberships are backfilled ACTIVE so the
-- operational write guard does not interrupt an already provisioned clinic.
-- Rollback: application rollback keeps these append-only records in place;
-- dropping them would erase lifecycle audit and is intentionally not automated.

CREATE TABLE platform_tenant_registry (
  tenant_id VARCHAR(132) PRIMARY KEY,
  display_name VARCHAR(256) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('PENDING_CONFIGURATION', 'ACTIVE', 'SUSPENDED')),
  status_version INTEGER NOT NULL DEFAULT 1 CHECK (status_version > 0),
  created_by VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE platform_clinic_registry (
  tenant_id VARCHAR(132) NOT NULL
    REFERENCES platform_tenant_registry(tenant_id),
  clinic_id VARCHAR(132) NOT NULL,
  display_name VARCHAR(256) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('PENDING_CONFIGURATION', 'ACTIVE', 'SUSPENDED')),
  status_version INTEGER NOT NULL DEFAULT 1 CHECK (status_version > 0),
  medplum_organization_ref VARCHAR(512),
  erp_company_ref VARCHAR(512),
  bindings_verified_at TIMESTAMPTZ,
  suspension_reason VARCHAR(512),
  provisioning_idempotency_hash CHAR(64) NOT NULL UNIQUE,
  created_by VARCHAR(256) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id)
);

CREATE TABLE platform_clinic_lifecycle_audit_event (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(32) NOT NULL CHECK (actor_role = 'PLATFORM_ADMIN'),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  from_status VARCHAR(32),
  to_status VARCHAR(32),
  subject_ref VARCHAR(512) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX platform_clinic_registry_status_idx
  ON platform_clinic_registry(status, updated_at DESC);

CREATE INDEX platform_clinic_lifecycle_audit_scope_idx
  ON platform_clinic_lifecycle_audit_event(tenant_id, clinic_id, created_at DESC);

CREATE TABLE clinical_scribe_audio_object (
  storage_object_ref VARCHAR(256) PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(256) NOT NULL,
  session_id UUID NOT NULL,
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  content_type VARCHAR(96),
  file_name VARCHAR(256),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinical_scribe_audio_expiry_idx
  ON clinical_scribe_audio_object(expires_at);

ALTER TABLE identity_role_assignment
  DROP CONSTRAINT IF EXISTS identity_role_assignment_role_check;

ALTER TABLE identity_role_assignment
  ADD CONSTRAINT identity_role_assignment_role_check
  CHECK (role IN ('DOCTOR', 'NURSE', 'CLINIC_ADMIN', 'PLATFORM_ADMIN'));

INSERT INTO platform_tenant_registry (
  tenant_id, display_name, status, created_by, correlation_id
)
SELECT DISTINCT
  tenant_id, tenant_id, 'ACTIVE', 'migration-0038', 'migration-0038'
FROM identity_clinic_membership
ON CONFLICT (tenant_id) DO NOTHING;

INSERT INTO platform_clinic_registry (
  tenant_id, clinic_id, display_name, is_primary, status,
  medplum_organization_ref, erp_company_ref, bindings_verified_at,
  provisioning_idempotency_hash, created_by, correlation_id
)
SELECT
  membership.tenant_id,
  membership.clinic_id,
  membership.clinic_id,
  TRUE,
  'ACTIVE',
  'legacy:medplum:' || membership.clinic_id,
  'legacy:erp:' || membership.clinic_id,
  CURRENT_TIMESTAMP,
  md5('migration-0038:' || membership.tenant_id || ':' || membership.clinic_id) ||
    md5('migration-0038:scope:' || membership.tenant_id || ':' || membership.clinic_id),
  'migration-0038',
  'migration-0038'
FROM (
  SELECT DISTINCT tenant_id, clinic_id
  FROM identity_clinic_membership
) membership
ON CONFLICT (tenant_id, clinic_id) DO NOTHING;
