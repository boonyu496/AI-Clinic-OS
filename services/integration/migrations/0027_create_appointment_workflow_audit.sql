-- ACI-0181 data impact: extends short-lived patient-confirmation receipts so a
-- receipt can bind to either one Encounter request or one Appointment request,
-- never both. Appointment facts remain exclusively in Medplum/FHIR. The new
-- audit table stores minimum identifiers and hashes only; no demographics,
-- appointment reason text or FHIR payloads are persisted here.
ALTER TABLE patient_confirmation_receipt
  ADD COLUMN appointment_idempotency_key_hash CHAR(64),
  ADD COLUMN appointment_id VARCHAR(128),
  ADD CONSTRAINT patient_confirmation_single_binding_ck CHECK (
    NOT (
      encounter_idempotency_key_hash IS NOT NULL
      AND appointment_idempotency_key_hash IS NOT NULL
    )
  );

CREATE UNIQUE INDEX patient_confirmation_receipt_scope_appointment_idx
  ON patient_confirmation_receipt (tenant_id, clinic_id, appointment_id)
  WHERE appointment_id IS NOT NULL;

CREATE TABLE appointment_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('ATTEMPTED', 'SUCCEEDED', 'FAILED')),
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128),
  appointment_id VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX appointment_audit_scope_time_idx
  ON appointment_audit_event (tenant_id, clinic_id, created_at DESC);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE appointment_audit_event;
-- DROP INDEX patient_confirmation_receipt_scope_appointment_idx;
-- ALTER TABLE patient_confirmation_receipt DROP CONSTRAINT patient_confirmation_single_binding_ck;
-- ALTER TABLE patient_confirmation_receipt DROP COLUMN appointment_id;
-- ALTER TABLE patient_confirmation_receipt DROP COLUMN appointment_idempotency_key_hash;
