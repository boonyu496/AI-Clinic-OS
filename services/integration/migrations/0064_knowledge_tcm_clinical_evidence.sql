-- ACI-0288 KP-02: retain source-located clinical evidence for reviewed herbs.
-- Existing rows remain NULL and therefore cannot become L4 candidate evidence.
-- Apply after 0063. Rollback before shared-environment acceptance:
-- ALTER TABLE knowledge_reference_drug DROP COLUMN source_locator,
--   DROP COLUMN tcm_pattern, DROP COLUMN indications;

ALTER TABLE knowledge_reference_drug
  ADD COLUMN indications TEXT,
  ADD COLUMN tcm_pattern VARCHAR(256),
  ADD COLUMN source_locator VARCHAR(256);
