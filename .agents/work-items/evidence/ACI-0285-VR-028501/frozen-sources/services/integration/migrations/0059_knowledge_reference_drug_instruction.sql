-- Migration 0059: create knowledge_reference_drug_instruction table.
-- Structured clinical western drug instruction / label reference layer.
-- Not a patient record, not ERP inventory.
-- Bound strictly to tenant_id, clinic_id, and release_id.
-- Rollback: DROP TABLE knowledge_reference_drug_instruction;

CREATE TABLE knowledge_reference_drug_instruction (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  drug_code VARCHAR(64) NOT NULL,
  generic_name VARCHAR(256) NOT NULL,
  approval_number VARCHAR(64),
  dosage_form VARCHAR(64),
  strength VARCHAR(128),
  indications JSONB NOT NULL,
  contraindications JSONB NOT NULL,
  adult_dosage JSONB NOT NULL,
  pediatric_dosage JSONB,
  precautions JSONB,
  interactions JSONB,
  adverse_reactions JSONB,
  source_name VARCHAR(128) NOT NULL,
  source_url VARCHAR(512),
  version_label VARCHAR(64) NOT NULL,
  published_date VARCHAR(32),
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_reference_drug_instruction_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_reference_drug_instruction_release_scope_fk
    FOREIGN KEY (release_id, tenant_id, clinic_id)
    REFERENCES knowledge_ingestion_release (id, tenant_id, clinic_id),
  CONSTRAINT knowledge_reference_drug_instruction_unique
    UNIQUE (tenant_id, clinic_id, release_id, drug_code)
);

CREATE INDEX knowledge_reference_drug_instruction_code_idx
  ON knowledge_reference_drug_instruction (tenant_id, clinic_id, release_id, drug_code);

CREATE INDEX knowledge_reference_drug_instruction_active_idx
  ON knowledge_reference_drug_instruction (tenant_id, clinic_id, drug_code, review_status);
