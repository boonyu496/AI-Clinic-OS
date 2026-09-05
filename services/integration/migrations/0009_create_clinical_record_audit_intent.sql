CREATE TABLE clinical_access_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinical_access_audit_scope_patient_idx
  ON clinical_access_audit_event (
    tenant_id,
    clinic_id,
    patient_id,
    created_at DESC
  );

CREATE TABLE clinical_write_intent (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  operation VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128),
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  idempotency_reference CHAR(64) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'OUTCOME_UNKNOWN')
  ),
  resource_type VARCHAR(64),
  resource_id VARCHAR(128),
  resource_version VARCHAR(64),
  last_error_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, clinic_id, operation, idempotency_reference)
);

CREATE INDEX clinical_write_intent_reconciliation_idx
  ON clinical_write_intent (status, updated_at)
  WHERE status IN ('PENDING', 'OUTCOME_UNKNOWN');

CREATE TABLE clinical_write_audit_event (
  id UUID PRIMARY KEY,
  intent_id UUID NOT NULL REFERENCES clinical_write_intent(id),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  resource_type VARCHAR(64),
  resource_id VARCHAR(128),
  resource_version VARCHAR(64),
  result VARCHAR(32) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinical_write_audit_intent_idx
  ON clinical_write_audit_event (intent_id, created_at);

-- Rollback before shared-environment acceptance only, after disabling all ACI-0114 writes:
-- DROP TABLE clinical_write_audit_event;
-- DROP TABLE clinical_write_intent;
-- DROP TABLE clinical_access_audit_event;
