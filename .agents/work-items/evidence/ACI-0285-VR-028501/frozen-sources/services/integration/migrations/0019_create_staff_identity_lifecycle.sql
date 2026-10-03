-- ACI-0143: staff identity lifecycle (invitations, sessions, TOTP enrollments).
-- All first-party rows are scoped by tenant_id + clinic_id; uniqueness is
-- enforced server-side by these constraints, never by frontend filtering.
-- Rollback: DROP TABLE staff_mfa_totp; DROP TABLE staff_session; DROP TABLE staff_invitation;
--           DROP TABLE identity_qualification_projection; DROP TABLE identity_role_assignment;
--           DROP TABLE identity_clinic_membership; DROP TABLE identity_user;

CREATE TABLE identity_user (
  id UUID PRIMARY KEY,
  issuer VARCHAR(2048) NOT NULL,
  subject VARCHAR(512) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED')),
  identity_version INTEGER NOT NULL DEFAULT 1 CHECK (identity_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (issuer, subject)
);

CREATE TABLE identity_clinic_membership (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES identity_user(id),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  effective_until TIMESTAMPTZ,
  membership_version INTEGER NOT NULL DEFAULT 1 CHECK (membership_version > 0),
  UNIQUE (user_id, tenant_id, clinic_id)
);

CREATE INDEX identity_clinic_membership_scope_idx
  ON identity_clinic_membership (tenant_id, clinic_id, status);

CREATE TABLE identity_role_assignment (
  id UUID PRIMARY KEY,
  membership_id UUID NOT NULL REFERENCES identity_clinic_membership(id),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  role VARCHAR(96) NOT NULL CHECK (role IN ('DOCTOR', 'NURSE', 'CLINIC_ADMIN')),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  effective_until TIMESTAMPTZ,
  assignment_version INTEGER NOT NULL DEFAULT 1 CHECK (assignment_version > 0),
  UNIQUE (membership_id, role)
);

CREATE TABLE identity_qualification_projection (
  id UUID PRIMARY KEY,
  membership_id UUID NOT NULL REFERENCES identity_clinic_membership(id),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  qualification_type VARCHAR(96) NOT NULL CHECK (qualification_type = 'PHYSICIAN'),
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
  practitioner_reference VARCHAR(512) NOT NULL,
  effective_from TIMESTAMPTZ,
  effective_until TIMESTAMPTZ,
  qualification_version INTEGER NOT NULL DEFAULT 1 CHECK (qualification_version > 0),
  UNIQUE (membership_id, qualification_type)
);

CREATE TABLE staff_invitation (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  email VARCHAR(320) NOT NULL,
  role VARCHAR(96) NOT NULL CHECK (role IN ('DOCTOR', 'NURSE', 'CLINIC_ADMIN')),
  invitation_token_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  invited_by VARCHAR(256) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_issuer VARCHAR(2048),
  accepted_subject VARCHAR(512)
);

CREATE UNIQUE INDEX staff_invitation_token_hash_idx
  ON staff_invitation (invitation_token_hash);

CREATE INDEX staff_invitation_scope_status_idx
  ON staff_invitation (tenant_id, clinic_id, status, created_at DESC);

CREATE TABLE staff_session (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  subject_id VARCHAR(256) NOT NULL,
  identity_session_hash CHAR(64) NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL,
  mfa_verified_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_reason VARCHAR(128),
  revoked_by VARCHAR(256)
);

CREATE UNIQUE INDEX staff_session_identity_hash_idx
  ON staff_session (tenant_id, clinic_id, identity_session_hash);

CREATE INDEX staff_session_scope_subject_idx
  ON staff_session (tenant_id, clinic_id, subject_id, issued_at DESC);

CREATE TABLE staff_mfa_totp (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  subject_id VARCHAR(256) NOT NULL,
  secret_ciphertext BYTEA NOT NULL,
  secret_iv BYTEA NOT NULL,
  secret_auth_tag BYTEA NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_CONFIRMATION'
    CHECK (status IN ('PENDING_CONFIRMATION', 'CONFIRMED', 'DISABLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX staff_mfa_totp_active_idx
  ON staff_mfa_totp (tenant_id, clinic_id, subject_id, status)
  WHERE status IN ('PENDING_CONFIRMATION', 'CONFIRMED');
