-- ACI-0308 / R3-R7 data impact:
-- 1. drug_shelf_location: optional physical storage location (cabinet/shelf/bin) for clinical drugs.
--    ERP Warehouse owns financial & quantity balance; shelf location is physical finding metadata.
-- 2. drug_shelf_location_audit: append-only audit trail for shelf location changes.
-- 3. drug_intake_draft: intake batches created manually, from spreadsheet, or via photo/OCR.
-- 4. drug_intake_audit: append-only audit for intake drafting, confirmation, and ERP posting.

CREATE TABLE drug_shelf_location (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  drug_catalog_item_id UUID NOT NULL REFERENCES drug_catalog_item(id),
  shelf_location VARCHAR(128) NOT NULL,
  notes TEXT,
  updated_by VARCHAR(128) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, drug_catalog_item_id)
);

CREATE INDEX drug_shelf_location_scope_idx
  ON drug_shelf_location (tenant_id, clinic_id, shelf_location);

CREATE TABLE drug_shelf_location_audit (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  drug_catalog_item_id UUID NOT NULL,
  old_shelf_location VARCHAR(128),
  new_shelf_location VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX drug_shelf_location_audit_scope_idx
  ON drug_shelf_location_audit (tenant_id, clinic_id, recorded_at DESC);

CREATE TABLE drug_intake_draft (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  draft_type VARCHAR(32) NOT NULL CHECK (draft_type IN ('MANUAL', 'SPREADSHEET', 'OCR_IMAGE')),
  status VARCHAR(32) NOT NULL CHECK (status IN ('DRAFT', 'CONFIRMED', 'POSTED', 'CANCELLED')),
  warehouse_code VARCHAR(140) NOT NULL,
  supplier_name VARCHAR(256),
  source_file_name VARCHAR(256),
  source_file_sha256 VARCHAR(64),
  lines_json JSONB NOT NULL,
  erp_stock_entry_id VARCHAR(140),
  idempotency_key VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT drug_intake_draft_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key)
);

CREATE INDEX drug_intake_draft_scope_status_idx
  ON drug_intake_draft (tenant_id, clinic_id, status, created_at DESC);

CREATE TABLE drug_intake_audit (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  draft_id UUID NOT NULL,
  action VARCHAR(64) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  erp_stock_entry_id VARCHAR(140),
  payload_hash CHAR(64) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX drug_intake_audit_scope_idx
  ON drug_intake_audit (tenant_id, clinic_id, recorded_at DESC);

-- Rollback:
-- DROP TABLE drug_intake_audit;
-- DROP TABLE drug_intake_draft;
-- DROP TABLE drug_shelf_location_audit;
-- DROP TABLE drug_shelf_location;
