-- ACI-0278: FAILED and OUTCOME_UNKNOWN are separate append-only attempts.
-- Historical rows remain intact. Only one successful terminal event is deduplicated.
DROP INDEX IF EXISTS clinical_record_audit_terminal_dedup_idx;
CREATE UNIQUE INDEX clinical_record_audit_terminal_dedup_idx
  ON clinical_record_audit_event (operation_id, event_type)
  WHERE operation_id IS NOT NULL AND event_type LIKE '%:SUCCEEDED';

-- Rollback requires first checking historical repeated FAILED rows. Recreating
-- the old index would reject them and reintroduce false 503 responses.
