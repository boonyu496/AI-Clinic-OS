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

-- Database-level append-only enforcement: a BEFORE mutation trigger rejects
-- UPDATE/DELETE/TRUNCATE even for the table owner; corrections must append a
-- new linked audit event instead of rewriting history.
CREATE FUNCTION prevent_clinical_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'clinical_record_audit_event is append-only';
END;
$$;

REVOKE EXECUTE ON FUNCTION prevent_clinical_audit_mutation() FROM PUBLIC;

CREATE TRIGGER clinical_audit_no_mutation
BEFORE UPDATE OR DELETE OR TRUNCATE ON clinical_record_audit_event
FOR EACH STATEMENT EXECUTE FUNCTION prevent_clinical_audit_mutation();

-- Dedicated runtime application role, separated from the migration owner:
-- INSERT/SELECT only, so audit history cannot be mutated by the app connection.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_integration_app') THEN
    CREATE ROLE clinic_integration_app LOGIN;
  END IF;
END
$$;

GRANT INSERT, SELECT ON clinical_record_audit_event TO clinic_integration_app;
REVOKE UPDATE, DELETE, TRUNCATE ON clinical_record_audit_event
  FROM clinic_integration_app;

-- Runtime composition note: server.ts must connect with the
-- clinic_integration_app role for audit writes; permission verification
-- (UPDATE/DELETE/TRUNCATE rejection with a real role connection) requires a
-- PostgreSQL integration environment and is gated with the synthetic
-- Medplum integration run.
-- Rollback: DROP TRIGGER clinical_audit_no_mutation ON clinical_record_audit_event;
-- Rollback: DROP FUNCTION prevent_clinical_audit_mutation();
-- Rollback: DROP TABLE clinical_record_audit_event;
-- Permissions: service account requires INSERT (and SELECT for audit review) on
-- this table only; no privilege escalation beyond the existing audit tables.
