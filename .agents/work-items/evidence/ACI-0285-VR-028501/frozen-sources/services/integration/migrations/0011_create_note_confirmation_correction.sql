-- ACI-0115: formal note confirmation/correction state machine (R1-R6 owner-approved).
-- Additive migration: no existing rows or columns are rewritten.
-- R1: explicit doctor-only confirmation promotes a draft to CLINICIAN_CONFIRMED.
-- R3: corrections append immutable revisions linked by predecessor chains.

ALTER TABLE encounter_note_draft
  ADD COLUMN formal_state VARCHAR(32) NOT NULL DEFAULT 'DRAFT'
    CHECK (formal_state IN ('DRAFT', 'CLINICIAN_CONFIRMED', 'ENTERED_IN_ERROR')),
  ADD COLUMN current_revision_no INTEGER
    CHECK (current_revision_no IS NULL OR current_revision_no >= 0);

CREATE TABLE encounter_note_revision (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  note_id UUID NOT NULL REFERENCES encounter_note_draft(id),
  revision_no INTEGER NOT NULL CHECK (revision_no >= 0),
  predecessor_revision_id UUID REFERENCES encounter_note_revision(id),
  subjective TEXT,
  objective TEXT,
  assessment TEXT,
  plan TEXT,
  content_hash CHAR(64) NOT NULL,
  reason_code VARCHAR(48),
  reason_detail TEXT,
  confirmed_by VARCHAR(256) NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT encounter_note_revision_scope_unique UNIQUE (tenant_id, clinic_id, note_id, revision_no),
  CONSTRAINT encounter_note_revision_idempotency_unique UNIQUE (tenant_id, clinic_id, idempotency_key_hash),
  -- revision 0 is the original confirmation snapshot and must not carry a correction reason;
  -- corrections (revision_no >= 1) MUST declare a structured reason code (R5).
  CONSTRAINT encounter_note_revision_reason_check CHECK (
    (revision_no = 0 AND reason_code IS NULL AND reason_detail IS NULL)
    OR (revision_no >= 1 AND reason_code IS NOT NULL)
  ),
  CONSTRAINT encounter_note_revision_has_content CHECK (
    subjective IS NOT NULL OR objective IS NOT NULL OR assessment IS NOT NULL OR plan IS NOT NULL
  )
);

CREATE INDEX encounter_note_revision_scope_encounter_idx
  ON encounter_note_revision (tenant_id, clinic_id, encounter_id, revision_no);

-- Append-only enforcement: the runtime role must never mutate confirmation history.
REVOKE UPDATE, DELETE, TRUNCATE ON encounter_note_revision FROM PUBLIC;

CREATE OR REPLACE FUNCTION prevent_encounter_note_revision_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'encounter_note_revision is append-only';
END;
$$;

REVOKE EXECUTE ON FUNCTION prevent_encounter_note_revision_mutation() FROM PUBLIC;

CREATE TRIGGER encounter_note_revision_no_mutation
BEFORE UPDATE OR DELETE OR TRUNCATE ON encounter_note_revision
FOR EACH STATEMENT EXECUTE FUNCTION prevent_encounter_note_revision_mutation();

-- Standalone clinical record audit event table for ATTEMPTED/SUCCEEDED/FAILED state machine audit
CREATE TABLE IF NOT EXISTS clinical_record_audit_event (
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

CREATE UNIQUE INDEX IF NOT EXISTS clinical_record_audit_terminal_dedup_idx
  ON clinical_record_audit_event (operation_id, event_type)
  WHERE operation_id IS NOT NULL
    AND event_type NOT LIKE '%:ATTEMPTED';

CREATE INDEX IF NOT EXISTS clinical_record_audit_scope_patient_idx
  ON clinical_record_audit_event (
    tenant_id,
    clinic_id,
    patient_id,
    created_at DESC
  );

CREATE INDEX IF NOT EXISTS clinical_record_audit_scope_actor_idx
  ON clinical_record_audit_event (
    tenant_id,
    clinic_id,
    actor_id,
    created_at DESC
  );

REVOKE UPDATE, DELETE, TRUNCATE ON clinical_record_audit_event FROM PUBLIC;

CREATE OR REPLACE FUNCTION prevent_clinical_record_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'clinical_record_audit_event is append-only';
END;
$$;

REVOKE EXECUTE ON FUNCTION prevent_clinical_record_audit_mutation() FROM PUBLIC;

DROP TRIGGER IF EXISTS clinical_record_audit_no_mutation ON clinical_record_audit_event;
CREATE TRIGGER clinical_record_audit_no_mutation
BEFORE UPDATE OR DELETE OR TRUNCATE ON clinical_record_audit_event
FOR EACH STATEMENT EXECUTE FUNCTION prevent_clinical_record_audit_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_integration_app') THEN
    GRANT INSERT, SELECT ON encounter_note_revision TO clinic_integration_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON encounter_note_revision FROM clinic_integration_app;
    GRANT INSERT, SELECT ON clinical_record_audit_event TO clinic_integration_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON clinical_record_audit_event FROM clinic_integration_app;
  END IF;
END
$$;

-- Data impact: additive table + two nullable/defaulted columns on encounter_note_draft;
-- existing drafts default to formal_state='DRAFT' with NULL current_revision_no.
-- No backfill: no confirmed notes exist before this feature.
-- Rollback: DROP TABLE IF EXISTS clinical_record_audit_event;
--           DROP TABLE IF EXISTS encounter_note_revision;
--           ALTER TABLE encounter_note_draft DROP COLUMN IF EXISTS current_revision_no, DROP COLUMN IF EXISTS formal_state;
