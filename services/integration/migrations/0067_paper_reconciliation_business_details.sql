-- ACI-0295 R7: add structured business details and explicit correction/adjudication proof for paper reconciliation.
ALTER TABLE paper_reconciliation_records
  ADD COLUMN IF NOT EXISTS business_details JSONB;
ALTER TABLE paper_reconciliation_records
  ADD COLUMN IF NOT EXISTS correction_reference_id VARCHAR(128);
ALTER TABLE paper_reconciliation_records
  ADD COLUMN IF NOT EXISTS adjudication_reason TEXT;

-- Rollback:
-- ALTER TABLE paper_reconciliation_records DROP COLUMN IF EXISTS adjudication_reason;
-- ALTER TABLE paper_reconciliation_records DROP COLUMN IF EXISTS correction_reference_id;
-- ALTER TABLE paper_reconciliation_records DROP COLUMN IF EXISTS business_details;
