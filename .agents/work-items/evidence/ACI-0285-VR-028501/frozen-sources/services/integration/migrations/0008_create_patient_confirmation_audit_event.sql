CREATE TABLE patient_confirmation_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  confirmation_id UUID NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (
    tenant_id,
    clinic_id,
    event_type,
    actor_id,
    patient_id,
    confirmation_id
  )
);

CREATE INDEX patient_confirmation_audit_scope_patient_idx
  ON patient_confirmation_audit_event (
    tenant_id,
    clinic_id,
    patient_id,
    created_at DESC
  );

-- Rollback before shared-environment acceptance only:
-- DROP TABLE patient_confirmation_audit_event;
