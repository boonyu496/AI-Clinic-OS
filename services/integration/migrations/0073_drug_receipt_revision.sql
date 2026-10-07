-- Preserve the original ERP input while a reviewed, unposted receipt is being corrected.
ALTER TABLE drug_purchase_receipt_intent ADD COLUMN revision_from_json JSONB;
-- Existing rows remain NULL; no historical receipt or ledger is changed.
-- Rollback only after all revision_from_json values are NULL:
-- ALTER TABLE drug_purchase_receipt_intent DROP COLUMN revision_from_json;
