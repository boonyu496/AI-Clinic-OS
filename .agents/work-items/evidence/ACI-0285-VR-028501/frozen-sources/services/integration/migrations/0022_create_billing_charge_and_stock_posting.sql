-- ACI-0165 data impact: new empty tenant/clinic-scoped billing charge,
-- billing idempotency, billing audit, and stock posting tables.
-- Charge JSON is the Integration operating view, not a second ERP ledger.
-- Audit stores only identifiers, action, outcome and a reference hash.
-- Stock posting JSON stores operational posting fields (item codes, quantities,
-- ERP/FHIR identifiers). Historical rows: none; tables start empty.
CREATE TABLE billing_charge (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  charge_id VARCHAR(64) NOT NULL,
  charge_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, charge_id)
);

CREATE INDEX billing_charge_scope_updated_idx
  ON billing_charge (tenant_id, clinic_id, updated_at DESC);

CREATE TABLE billing_charge_idempotency (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  operation_key_hash CHAR(64) NOT NULL,
  charge_id VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, operation_key_hash)
);

CREATE TABLE billing_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  charge_id VARCHAR(64),
  operation_id VARCHAR(128),
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX billing_audit_scope_created_idx
  ON billing_audit_event (tenant_id, clinic_id, created_at DESC);

CREATE TABLE stock_posting (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  record_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT stock_posting_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key_hash)
);

CREATE INDEX stock_posting_scope_encounter_idx
  ON stock_posting (tenant_id, clinic_id, encounter_id);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE stock_posting;
-- DROP TABLE billing_audit_event;
-- DROP TABLE billing_charge_idempotency;
-- DROP TABLE billing_charge;
