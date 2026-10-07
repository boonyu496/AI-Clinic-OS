-- Enforce scope in database references, preserving historical inconsistencies for reconciliation.
CREATE UNIQUE INDEX drug_catalog_item_scoped_id ON drug_catalog_item(tenant_id,clinic_id,id);
ALTER TABLE drug_shelf_location ADD CONSTRAINT drug_shelf_scoped_catalog_fk
 FOREIGN KEY(tenant_id,clinic_id,drug_catalog_item_id) REFERENCES drug_catalog_item(tenant_id,clinic_id,id) NOT VALID;
ALTER TABLE drug_shelf_location_audit ADD CONSTRAINT drug_shelf_audit_scoped_catalog_fk
 FOREIGN KEY(tenant_id,clinic_id,drug_catalog_item_id) REFERENCES drug_catalog_item(tenant_id,clinic_id,id) NOT VALID;
ALTER TABLE drug_item_import_audit ADD CONSTRAINT drug_item_audit_scoped_catalog_fk
 FOREIGN KEY(tenant_id,clinic_id,catalog_item_id) REFERENCES drug_catalog_item(tenant_id,clinic_id,id) NOT VALID;
ALTER TABLE drug_intake_audit ADD CONSTRAINT drug_intake_audit_scoped_draft_fk
 FOREIGN KEY(tenant_id,clinic_id,draft_id) REFERENCES drug_intake_draft(tenant_id,clinic_id,id) NOT VALID;
-- Validate each constraint only after a read-only scope reconciliation; never delete historic rows.
-- Rollback: drop the four constraints above, then DROP INDEX drug_catalog_item_scoped_id.
