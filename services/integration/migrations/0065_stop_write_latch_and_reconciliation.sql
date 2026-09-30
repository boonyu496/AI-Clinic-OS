-- ACI-0295 data impact: tenant/clinic-scoped stop-write latch, paper reconciliation records, doctor sign-offs, and audit events.
-- Historical rows: none; tables start empty. Default clinic state is ACTIVE.
-- Operational facts: latch status, outage reason, paper reconciliation ledger, doctor sign-off snapshot, append-only audit trail.

CREATE TABLE IF NOT EXISTS stop_write_latch (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  mode VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  latched_at TIMESTAMPTZ,
  latched_by JSONB,
  reason TEXT,
  transitioned_to_read_only_at TIMESTAMPTZ,
  transitioned_to_read_only_by JSONB,
  released_at TIMESTAMPTZ,
  released_by JSONB,
  release_note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id)
);

CREATE TABLE IF NOT EXISTS paper_reconciliation_records (
  id VARCHAR(64) NOT NULL,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  paper_doc_type VARCHAR(32) NOT NULL,
  paper_serial_no VARCHAR(64) NOT NULL,
  electronic_reference_id VARCHAR(128) NOT NULL,
  patient_identifier VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  discrepancy_note TEXT,
  disposition_action VARCHAR(64),
  resolution_note TEXT,
  resolved_by JSONB,
  resolved_at TIMESTAMPTZ,
  reconciled_by JSONB NOT NULL,
  reconciled_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, id),
  UNIQUE (tenant_id, clinic_id, paper_doc_type, paper_serial_no)
);

CREATE INDEX IF NOT EXISTS paper_reconciliation_records_scope_status_idx
  ON paper_reconciliation_records (tenant_id, clinic_id, status);

CREATE TABLE IF NOT EXISTS paper_reconciliation_signoffs (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  signed_doctor_id VARCHAR(64) NOT NULL,
  signed_doctor_name VARCHAR(128) NOT NULL,
  signed_at TIMESTAMPTZ NOT NULL,
  sign_off_note TEXT NOT NULL,
  summary_hash VARCHAR(128) NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id)
);

CREATE TABLE IF NOT EXISTS stop_write_audit_events (
  id VARCHAR(64) NOT NULL,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  action VARCHAR(64) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  actor_role VARCHAR(64) NOT NULL,
  actor_name VARCHAR(128),
  correlation_id VARCHAR(64),
  details JSONB,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, id)
);

CREATE INDEX IF NOT EXISTS stop_write_audit_events_scope_occurred_idx
  ON stop_write_audit_events (tenant_id, clinic_id, occurred_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS stop_write_audit_events;
-- DROP TABLE IF EXISTS paper_reconciliation_signoffs;
-- DROP TABLE IF EXISTS paper_reconciliation_records;
-- DROP TABLE IF EXISTS stop_write_latch;
