-- ACI-0214: clinic catalog clinical safety code for prescription bind.
-- Empty clinical_code stays fail-closed until backfilled. Do not guess from Chinese names.
-- Rollback: ALTER TABLE drug_catalog_item DROP COLUMN clinical_code;

ALTER TABLE drug_catalog_item
  ADD COLUMN clinical_code VARCHAR(64);
