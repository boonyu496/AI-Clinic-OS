-- WP-4.2 ACI-0235 repair: durable clinic-authored formula write intent
-- and original-key operation receipts. One unresolved write per clinic.
-- Receipts are keyed by actor + original auditId (Idempotency-Key).
-- 0055 has not been applied to a shared environment; this additive
-- migration keeps 0048/0055 untouched.
-- Rollback before shared-environment acceptance:
--   DROP TABLE IF EXISTS knowledge_clinic_formula_write_intent;
--   DROP TABLE IF EXISTS knowledge_clinic_formula_operation_receipt;

CREATE TABLE knowledge_clinic_formula_operation_receipt (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  audit_id UUID NOT NULL,
  release_id UUID NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('SUCCEEDED', 'OUTCOME_UNKNOWN')),
  formula_code VARCHAR(32) NOT NULL,
  formula_name VARCHAR(64) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, actor_id, audit_id)
);

CREATE INDEX knowledge_clinic_formula_operation_receipt_scope_idx
  ON knowledge_clinic_formula_operation_receipt (
    tenant_id,
    clinic_id,
    created_at DESC
  );

CREATE TABLE knowledge_clinic_formula_write_intent (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  audit_id UUID NOT NULL,
  release_id UUID NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('IN_PROGRESS', 'OUTCOME_UNKNOWN')),
  formula_code VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id)
);
