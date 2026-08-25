CREATE TABLE clinical_record_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(256) NOT NULL,
  encounter_id VARCHAR(256),
  resource_type VARCHAR(64),
  resource_id VARCHAR(256),
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  operation_id VARCHAR(64),
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Terminal-state dedup: the same idempotent operation must not record the same
-- terminal outcome twice; ATTEMPTED attempts are preserved for retry tracing.
CREATE UNIQUE INDEX clinical_record_audit_terminal_dedup_idx
  ON clinical_record_audit_event (operation_id, event_type)
  WHERE operation_id IS NOT NULL
    AND event_type NOT LIKE '%:ATTEMPTED';

CREATE INDEX clinical_record_audit_scope_patient_idx
  ON clinical_record_audit_event (
    tenant_id,
    clinic_id,
    patient_id,
    created_at DESC
  );

CREATE INDEX clinical_record_audit_scope_actor_idx
  ON clinical_record_audit_event (
    tenant_id,
    clinic_id,
    actor_id,
    created_at DESC
  );

-- Data impact: new standalone audit table; no existing rows are modified.
-- No backfill: the audited endpoints did not exist before candidate b6dcdd0;
-- fabricating historical audit events is prohibited.
-- operation_id is an HMAC-SHA-256 digest derived with the managed audit key;
-- the raw Idempotency-Key is never stored.
-- Backward compatible: additive table creation only, no changes to existing tables.
-- Append-only: the application role must never mutate audit history.
REVOKE UPDATE, DELETE, TRUNCATE ON clinical_record_audit_event FROM PUBLIC;

-- Rollback: DROP TABLE clinical_record_audit_event;
-- Permissions: service account requires INSERT (and SELECT for audit review) on
-- this table only; no privilege escalation beyond the existing audit tables.
