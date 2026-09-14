-- ACI-0215 data impact: new empty tenant/clinic-scoped clinical catalog
-- to ERP item mapping. This is operational configuration, not a clinical
-- note and not an inventory ledger. Historical rows: none; table starts
-- empty. Do not backfill or guess ERP codes from Chinese names.
CREATE TABLE clinical_drug_erp_item_mapping (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  catalog_item_id UUID NOT NULL,
  erp_item_code VARCHAR(128) NOT NULL,
  specification VARCHAR(256) NOT NULL,
  base_stock_unit VARCHAR(64) NOT NULL,
  dispensing_unit VARCHAR(32) NOT NULL,
  unit_conversion_version VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL,
  mapping_version INTEGER NOT NULL,
  confirmed_by VARCHAR(128) NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT clinical_drug_erp_item_mapping_status_check
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
  CONSTRAINT clinical_drug_erp_item_mapping_version_check
    CHECK (mapping_version >= 1)
);

CREATE UNIQUE INDEX clinical_drug_erp_item_mapping_active_catalog_uidx
  ON clinical_drug_erp_item_mapping (tenant_id, clinic_id, catalog_item_id)
  WHERE status = 'ACTIVE';

CREATE UNIQUE INDEX clinical_drug_erp_item_mapping_active_erp_uidx
  ON clinical_drug_erp_item_mapping (tenant_id, clinic_id, erp_item_code)
  WHERE status = 'ACTIVE';

CREATE INDEX clinical_drug_erp_item_mapping_scope_catalog_idx
  ON clinical_drug_erp_item_mapping (tenant_id, clinic_id, catalog_item_id);

CREATE TABLE clinical_drug_erp_item_mapping_audit (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  mapping_id UUID,
  catalog_item_id UUID,
  erp_item_code VARCHAR(128),
  mapping_version INTEGER,
  failure_code VARCHAR(64),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinical_drug_erp_item_mapping_audit_scope_idx
  ON clinical_drug_erp_item_mapping_audit (tenant_id, clinic_id, recorded_at);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE clinical_drug_erp_item_mapping_audit;
-- DROP TABLE clinical_drug_erp_item_mapping;
