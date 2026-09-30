-- ACI-0295 R4: retain the verified formal-system receipt for each resolved paper discrepancy.
-- Existing rows remain NULL. They do not acquire verification by migration; any old
-- RESOLVED row without a receipt must be treated as unresolved during release.
ALTER TABLE paper_reconciliation_records
  ADD COLUMN IF NOT EXISTS official_receipt_id VARCHAR(256);

-- A new latch starts a new immutable reconciliation batch. Legacy rows stay
-- unbound and can never count as evidence for a new release.
ALTER TABLE stop_write_latch
  ADD COLUMN IF NOT EXISTS cycle_id UUID;
ALTER TABLE paper_reconciliation_records
  ADD COLUMN IF NOT EXISTS cycle_id UUID;
CREATE INDEX IF NOT EXISTS paper_reconciliation_records_cycle_idx
  ON paper_reconciliation_records (tenant_id, clinic_id, cycle_id);

-- Rollback (only after confirming no new resolution receipts need preservation):
-- ALTER TABLE paper_reconciliation_records DROP COLUMN IF EXISTS official_receipt_id;
-- DROP INDEX IF EXISTS paper_reconciliation_records_cycle_idx;
-- ALTER TABLE paper_reconciliation_records DROP COLUMN IF EXISTS cycle_id;
-- ALTER TABLE stop_write_latch DROP COLUMN IF EXISTS cycle_id;
