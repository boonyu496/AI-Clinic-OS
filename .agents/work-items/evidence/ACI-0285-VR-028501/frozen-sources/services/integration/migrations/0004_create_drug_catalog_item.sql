-- WP-MVP-01A data impact: creates an empty, tenant/clinic-scoped LocalProvider read model.
-- No historical operational inventory, ERP, prescription, pricing, batch, or dispensing data is migrated.
CREATE TABLE drug_catalog_item (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  name VARCHAR(256) NOT NULL,
  generic_name VARCHAR(256),
  brand_name VARCHAR(256),
  search_terms TEXT NOT NULL,
  specification VARCHAR(256),
  dosage_form VARCHAR(128),
  category VARCHAR(128),
  base_stock_unit VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')),
  source_system VARCHAR(64) NOT NULL CHECK (source_system = 'LOCAL_MVP'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX drug_catalog_item_scope_status_name_idx
  ON drug_catalog_item (tenant_id, clinic_id, status, name, id);

-- Rollback: DROP TABLE drug_catalog_item;
