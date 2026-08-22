-- WP-MVP-01B data impact: creates a tenant/clinic-scoped inventory status summary read model.
-- It does not store quantities, stock ledgers, stock movements, batches, expiry, warehouses, suppliers, purchasing, dispensing, or ERP data.
CREATE TABLE inventory_status_snapshot (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  drug_catalog_item_id UUID NOT NULL REFERENCES drug_catalog_item(id),
  reported_status VARCHAR(32) NOT NULL CHECK (reported_status IN ('IN_STOCK', 'OUT_OF_STOCK')),
  source_system VARCHAR(64) NOT NULL CHECK (source_system = 'LOCAL_MVP_STATUS'),
  source_updated_at TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT inventory_status_snapshot_validity_check
    CHECK (valid_until > source_updated_at),
  CONSTRAINT inventory_status_snapshot_scope_drug_source_unique
    UNIQUE (tenant_id, clinic_id, drug_catalog_item_id, source_system)
);

CREATE INDEX inventory_status_snapshot_scope_drug_idx
  ON inventory_status_snapshot (tenant_id, clinic_id, drug_catalog_item_id);

-- Rollback: DROP TABLE inventory_status_snapshot;
