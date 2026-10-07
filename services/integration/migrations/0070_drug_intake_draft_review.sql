-- Draft review only. Posted records and receipt intents remain immutable.
ALTER TABLE drug_intake_draft ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE drug_intake_draft ADD COLUMN source_sheet_name VARCHAR(256);
ALTER TABLE drug_intake_audit ADD COLUMN draft_revision_json JSONB;
CREATE UNIQUE INDEX drug_intake_draft_scoped_id_unique ON drug_intake_draft(tenant_id,clinic_id,id);
ALTER TABLE drug_purchase_receipt_intent ADD CONSTRAINT drug_receipt_intent_scoped_draft_fk
 FOREIGN KEY(tenant_id,clinic_id,draft_id) REFERENCES drug_intake_draft(tenant_id,clinic_id,id) NOT VALID;
-- NOT VALID preserves historical rows for explicit reconciliation; new writes are checked.
-- Rollback after confirming no edits depend on these versions:
-- ALTER TABLE drug_purchase_receipt_intent DROP CONSTRAINT drug_receipt_intent_scoped_draft_fk;
-- DROP INDEX drug_intake_draft_scoped_id_unique;
-- ALTER TABLE drug_intake_audit DROP COLUMN draft_revision_json;
-- ALTER TABLE drug_intake_draft DROP COLUMN source_sheet_name;
-- ALTER TABLE drug_intake_draft DROP COLUMN version;
