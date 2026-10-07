-- A human-confirmed new supplier is an ERP master record, never an invoice or payable.
CREATE TABLE drug_supplier_import_audit (
 id UUID PRIMARY KEY, tenant_id VARCHAR(132) NOT NULL, clinic_id VARCHAR(132) NOT NULL,
 supplier_code VARCHAR(140), action VARCHAR(64) NOT NULL, payload_hash CHAR(64) NOT NULL,
 actor_id VARCHAR(128) NOT NULL, actor_role VARCHAR(32) NOT NULL,
 correlation_id VARCHAR(128) NOT NULL, recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX drug_supplier_import_audit_scope ON drug_supplier_import_audit(tenant_id,clinic_id,recorded_at);
CREATE TRIGGER drug_supplier_audit_immutable BEFORE UPDATE OR DELETE ON drug_supplier_import_audit
 FOR EACH ROW EXECUTE FUNCTION reject_drug_import_audit_change();
-- Rollback only after retaining the append-only history in a protected archive:
-- DROP TRIGGER drug_supplier_audit_immutable ON drug_supplier_import_audit;
-- DROP TABLE drug_supplier_import_audit;
