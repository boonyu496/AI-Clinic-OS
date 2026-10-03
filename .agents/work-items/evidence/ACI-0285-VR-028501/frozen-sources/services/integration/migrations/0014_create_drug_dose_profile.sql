-- ACI-0121 data impact: adds an empty, tenant/clinic-scoped clinical dose profile
-- for LOCAL_MVP catalog items. Does not rewrite 0004/0005. Does not store
-- purchasing/stock-pack conversion, ERP quantities, prices, batches, expiry,
-- prescriptions, or dispensing transactions.
CREATE TABLE drug_dose_profile (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  drug_catalog_item_id UUID NOT NULL REFERENCES drug_catalog_item(id),
  strength_amount NUMERIC(18, 6) NOT NULL,
  strength_unit VARCHAR(32) NOT NULL,
  dispensing_unit VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT drug_dose_profile_amount_positive
    CHECK (strength_amount > 0),
  CONSTRAINT drug_dose_profile_strength_unit_check
    CHECK (strength_unit IN ('mg', 'mcg', 'g', 'mL', 'IU', 'unit')),
  CONSTRAINT drug_dose_profile_dispensing_unit_check
    CHECK (
      dispensing_unit IN ('tablet', 'capsule', 'drop', 'puff', 'mL', 'patch', 'unit')
    ),
  CONSTRAINT drug_dose_profile_scope_drug_unique
    UNIQUE (tenant_id, clinic_id, drug_catalog_item_id)
);

CREATE INDEX drug_dose_profile_scope_drug_idx
  ON drug_dose_profile (tenant_id, clinic_id, drug_catalog_item_id);

-- Rollback: DROP TABLE drug_dose_profile;
