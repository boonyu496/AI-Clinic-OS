-- Persist this-patient signed-prescription copy source on the working-layer
-- draft so refresh can still show encounter/prescription/version. Not a second
-- formal Rx store and not a clinic template table.
-- Rollback before shared acceptance:
--   ALTER TABLE prescription_draft DROP COLUMN IF EXISTS copied_from_json;

ALTER TABLE prescription_draft
  ADD COLUMN copied_from_json JSONB;
