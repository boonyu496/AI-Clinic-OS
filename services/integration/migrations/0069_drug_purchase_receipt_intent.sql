-- R5/R6: durable scoped receipt operation and native ERP evidence.
-- Existing Material Receipt history is preserved; it is not upgraded to verified procurement.
ALTER TABLE drug_intake_draft ADD COLUMN purchase_receipt_result JSONB;
ALTER TABLE drug_catalog_item ADD COLUMN manufacturer VARCHAR(256);
ALTER TABLE drug_catalog_item ADD COLUMN inventory_source_item_code VARCHAR(140);
CREATE UNIQUE INDEX drug_catalog_inventory_source_unique ON drug_catalog_item
 (tenant_id,clinic_id,inventory_source_item_code) WHERE inventory_source_item_code IS NOT NULL;
ALTER TABLE drug_intake_audit ADD COLUMN erp_purchase_receipt_id VARCHAR(140);
CREATE TABLE drug_item_import_audit (
 id UUID PRIMARY KEY, tenant_id VARCHAR(132) NOT NULL, clinic_id VARCHAR(132) NOT NULL,
 erp_item_code VARCHAR(140) NOT NULL, catalog_item_id UUID,
 action VARCHAR(64) NOT NULL, payload_hash CHAR(64) NOT NULL,
 actor_id VARCHAR(128) NOT NULL, actor_role VARCHAR(32) NOT NULL,
 correlation_id VARCHAR(128) NOT NULL, recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE drug_purchase_receipt_intent (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  draft_id UUID NOT NULL REFERENCES drug_intake_draft(id),
  payload_hash CHAR(64) NOT NULL,
  supplier_code VARCHAR(140) NOT NULL,
  lease_id UUID,
  lease_until TIMESTAMPTZ,
  last_error_code VARCHAR(128),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, draft_id)
);
-- Audits must not be changed by ordinary integration statements.
CREATE FUNCTION reject_drug_import_audit_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'drug import audit is append-only'; END; $$;
CREATE TRIGGER drug_intake_audit_immutable BEFORE UPDATE OR DELETE ON drug_intake_audit
 FOR EACH ROW EXECUTE FUNCTION reject_drug_import_audit_change();
CREATE TRIGGER drug_shelf_audit_immutable BEFORE UPDATE OR DELETE ON drug_shelf_location_audit
 FOR EACH ROW EXECUTE FUNCTION reject_drug_import_audit_change();
CREATE TRIGGER drug_item_audit_immutable BEFORE UPDATE OR DELETE ON drug_item_import_audit
 FOR EACH ROW EXECUTE FUNCTION reject_drug_import_audit_change();
-- Rollback only after confirming no active intent or posted purchase result:
-- DROP TRIGGER drug_shelf_audit_immutable ON drug_shelf_location_audit;
-- DROP TRIGGER drug_intake_audit_immutable ON drug_intake_audit;
-- DROP FUNCTION reject_drug_import_audit_change();
-- DROP TABLE drug_purchase_receipt_intent;
-- ALTER TABLE drug_intake_draft DROP COLUMN purchase_receipt_result;
