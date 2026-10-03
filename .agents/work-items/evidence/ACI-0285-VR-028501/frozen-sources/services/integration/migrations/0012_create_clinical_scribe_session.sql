CREATE TABLE clinical_scribe_session (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(32) NOT NULL CHECK (actor_role = 'DOCTOR'),
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('RECORDING', 'PAUSED', 'STOPPED', 'CONSENT_WITHDRAWN')
  ),
  storage_state VARCHAR(32) NOT NULL CHECK (
    storage_state IN ('READY', 'DELETION_PENDING', 'DELETED')
  ),
  storage_object_ref VARCHAR(512) NOT NULL,
  consent_material_version VARCHAR(64) NOT NULL,
  consent_material_hash CHAR(64) NOT NULL,
  consent_subject VARCHAR(32) NOT NULL CHECK (
    consent_subject IN ('PATIENT', 'LEGAL_REPRESENTATIVE')
  ),
  consent_method VARCHAR(16) NOT NULL CHECK (
    consent_method IN ('VERBAL', 'WRITTEN')
  ),
  consent_confirmed_at TIMESTAMPTZ NOT NULL,
  start_idempotency_key_hash CHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  started_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  stopped_at TIMESTAMPTZ,
  consent_withdrawn_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  UNIQUE (tenant_id, clinic_id, encounter_id),
  UNIQUE (tenant_id, clinic_id, start_idempotency_key_hash)
);

CREATE INDEX clinical_scribe_session_expiry_idx
  ON clinical_scribe_session (storage_state, expires_at)
  WHERE storage_state <> 'DELETED';

CREATE TABLE clinical_scribe_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  session_id UUID NOT NULL REFERENCES clinical_scribe_session(id),
  event_type VARCHAR(64) NOT NULL,
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('SUCCEEDED', 'FAILED')),
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_key_hash CHAR(64),
  reference_hash CHAR(64) NOT NULL,
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX clinical_scribe_audit_idempotency_idx
  ON clinical_scribe_audit_event (
    tenant_id,
    clinic_id,
    session_id,
    event_type,
    idempotency_key_hash
  )
  WHERE idempotency_key_hash IS NOT NULL;

CREATE INDEX clinical_scribe_audit_scope_idx
  ON clinical_scribe_audit_event (
    tenant_id,
    clinic_id,
    encounter_id,
    created_at DESC
  );

-- Rollback before shared-environment acceptance only, after disabling all
-- ClinicalScribe traffic and verifying encrypted containers are reconciled:
-- DROP TABLE clinical_scribe_audit_event;
-- DROP TABLE clinical_scribe_session;
