-- WP-4.1 repair: persist clinic medical profile operation receipts by
-- tenant/clinic/actor/original idempotency key so later updates cannot
-- erase replay evidence. Status distinguishes known-success from
-- COMMIT-outcome-unknown. 0052 has not been applied to a shared
-- environment; this additive migration keeps 0052 untouched.
-- Rollback before shared-environment acceptance:
--   DROP TABLE IF EXISTS clinic_medical_profile_operation_receipt;

CREATE TABLE clinic_medical_profile_operation_receipt (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('SUCCEEDED', 'OUTCOME_UNKNOWN')),
  medicine_type VARCHAR(32) NOT NULL
    CHECK (medicine_type IN ('WESTERN', 'TCM', 'INTEGRATED')),
  version INTEGER NOT NULL CHECK (version > 0),
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, actor_id, idempotency_key)
);

CREATE INDEX clinic_medical_profile_operation_receipt_scope_idx
  ON clinic_medical_profile_operation_receipt (
    tenant_id,
    clinic_id,
    created_at DESC
  );
