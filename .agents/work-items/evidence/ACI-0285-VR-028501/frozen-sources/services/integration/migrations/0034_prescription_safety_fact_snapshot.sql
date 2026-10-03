-- ACI-0213: bind a read-only safety fact snapshot to the working-layer draft.
-- Snapshot is signing evidence, not a second patient record.
-- Old rows stay nullable until the next evaluate.
-- Rollback: ALTER TABLE prescription_draft
--   DROP COLUMN safety_snapshot_hash,
--   DROP COLUMN safety_snapshot_json;

ALTER TABLE prescription_draft
  ADD COLUMN safety_snapshot_hash CHAR(64),
  ADD COLUMN safety_snapshot_json JSONB;
