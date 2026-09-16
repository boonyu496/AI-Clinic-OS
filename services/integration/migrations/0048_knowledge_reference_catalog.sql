-- Phase 1 knowledge reference infrastructure.
-- Knowledge/reference layer only: not a patient record, not ERP inventory,
-- and not a second Medplum clinical store. Tables start empty. Do not copy
-- copyrighted label prose, xlsx, or GitHub clone bodies into git.
-- pgvector embeddings and clinic_medical_profile belong to later phases.
-- Formal acupuncture/moxibustion acts remain Medplum Procedure resources.
-- Rollback before shared-environment acceptance only: DROP the tables below.

CREATE TABLE knowledge_ingestion_release (
  id UUID PRIMARY KEY,
  dataset_id VARCHAR(64) NOT NULL,
  source_kind VARCHAR(32) NOT NULL,
  title VARCHAR(256) NOT NULL,
  publisher VARCHAR(256) NOT NULL,
  version_label VARCHAR(64) NOT NULL,
  license_kind VARCHAR(64) NOT NULL,
  source_url VARCHAR(512),
  source_revision VARCHAR(128),
  content_sha256 CHAR(64) NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  status VARCHAR(16) NOT NULL,
  review_status VARCHAR(16) NOT NULL,
  imported_by VARCHAR(128) NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by VARCHAR(128),
  reviewed_at TIMESTAMPTZ,
  CONSTRAINT knowledge_ingestion_release_source_check
    CHECK (source_kind IN (
      'OFFICIAL',
      'CLASSIC',
      'SCHOOL_OF_THOUGHT',
      'INTERNAL',
      'OPEN_SOURCE',
      'NMPA_PUBLIC_QUERY',
      'FIRST_PARTY',
      'SYNTHETIC_TEST_ONLY'
    )),
  CONSTRAINT knowledge_ingestion_release_status_check
    CHECK (status IN ('STAGED', 'ACTIVE', 'SUPERSEDED', 'REVOKED')),
  CONSTRAINT knowledge_ingestion_release_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_ingestion_release_license_check
    CHECK (license_kind IN (
      'SYNTHETIC_TEST_ONLY',
      'FIRST_PARTY_CLINIC_AUTHORED',
      'FIRST_PARTY_LICENSED',
      'NOT_LICENSED_FOR_REDISTRIBUTION',
      'OPEN_SOURCE',
      'PUBLIC_DOMAIN',
      'NMPA_PUBLIC_QUERY'
    )),
  CONSTRAINT knowledge_ingestion_release_sha_unique UNIQUE (content_sha256)
);

CREATE UNIQUE INDEX knowledge_ingestion_one_active_dataset_idx
  ON knowledge_ingestion_release (dataset_id)
  WHERE status = 'ACTIVE';

CREATE TABLE knowledge_reference_drug (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL REFERENCES knowledge_ingestion_release (id),
  tenant_id VARCHAR(132),
  clinic_id VARCHAR(132),
  drug_type VARCHAR(32) NOT NULL,
  generic_name VARCHAR(256) NOT NULL,
  pinyin VARCHAR(256),
  aliases JSONB,
  approval_number VARCHAR(64),
  atc_code VARCHAR(16),
  nedl_code VARCHAR(32),
  dosage_form VARCHAR(64),
  strength VARCHAR(128),
  manufacturer VARCHAR(256),
  tcm_category VARCHAR(64),
  tcm_nature VARCHAR(32),
  tcm_flavor JSONB,
  tcm_meridians JSONB,
  tcm_toxicity VARCHAR(32),
  pregnancy_category VARCHAR(16),
  data_source VARCHAR(64) NOT NULL,
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_reference_drug_type_check
    CHECK (drug_type IN ('WESTERN', 'TCM_PATENT', 'TCM_HERB')),
  CONSTRAINT knowledge_reference_drug_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_reference_drug_scope_check
    CHECK (
      (tenant_id IS NULL AND clinic_id IS NULL)
      OR (tenant_id IS NOT NULL AND clinic_id IS NOT NULL)
    )
);

CREATE INDEX knowledge_reference_drug_name_idx
  ON knowledge_reference_drug (release_id, generic_name);

CREATE TABLE knowledge_tcm_formula (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL REFERENCES knowledge_ingestion_release (id),
  tenant_id VARCHAR(132),
  clinic_id VARCHAR(132),
  formula_name VARCHAR(128) NOT NULL,
  formula_pinyin VARCHAR(128),
  aliases JSONB,
  source_type VARCHAR(32) NOT NULL,
  source_book VARCHAR(128),
  source_chapter VARCHAR(128),
  composition JSONB NOT NULL,
  functions TEXT,
  indications TEXT,
  tcm_pattern VARCHAR(256),
  copyright_status VARCHAR(32) NOT NULL,
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_tcm_formula_source_check
    CHECK (source_type IN ('CLASSIC', 'OFFICIAL', 'SCHOOL', 'CLINIC')),
  CONSTRAINT knowledge_tcm_formula_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_tcm_formula_scope_check
    CHECK (
      (tenant_id IS NULL AND clinic_id IS NULL)
      OR (tenant_id IS NOT NULL AND clinic_id IS NOT NULL)
    )
);

CREATE INDEX knowledge_tcm_formula_name_idx
  ON knowledge_tcm_formula (release_id, formula_name);

CREATE TABLE knowledge_classic_text (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL REFERENCES knowledge_ingestion_release (id),
  book_title VARCHAR(128) NOT NULL,
  book_author VARCHAR(64),
  book_dynasty VARCHAR(32),
  chapter_title VARCHAR(256) NOT NULL,
  chapter_number INTEGER,
  content_layer VARCHAR(32) NOT NULL,
  original_text TEXT NOT NULL,
  related_diseases JSONB,
  related_patterns JSONB,
  related_formulas JSONB,
  related_herbs JSONB,
  copyright_status VARCHAR(32) NOT NULL,
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_classic_text_layer_check
    CHECK (content_layer IN (
      'CLASSIC_ORIGINAL',
      'MODERN_ANNOTATION',
      'MODERN_INTERPRETATION'
    )),
  CONSTRAINT knowledge_classic_text_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED'))
);

CREATE INDEX knowledge_classic_text_book_idx
  ON knowledge_classic_text (release_id, book_title, chapter_number);

CREATE TABLE knowledge_tcm_diagnosis_code (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL REFERENCES knowledge_ingestion_release (id),
  code_system VARCHAR(64) NOT NULL DEFAULT 'urn:cn:gb-t-15657:2021',
  code VARCHAR(16) NOT NULL,
  display VARCHAR(256) NOT NULL,
  code_type VARCHAR(16) NOT NULL,
  parent_code VARCHAR(16),
  category_level INTEGER NOT NULL,
  icd10_mappings JSONB,
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_tcm_diagnosis_type_check
    CHECK (code_type IN ('DISEASE', 'SYNDROME', 'TREATMENT')),
  CONSTRAINT knowledge_tcm_diagnosis_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_tcm_diagnosis_code_unique
    UNIQUE (release_id, code_system, code)
);

CREATE TABLE knowledge_acupoint (
  id UUID PRIMARY KEY,
  release_id UUID NOT NULL REFERENCES knowledge_ingestion_release (id),
  code VARCHAR(16) NOT NULL,
  chinese_name VARCHAR(32) NOT NULL,
  pinyin VARCHAR(64),
  meridian_code VARCHAR(8) NOT NULL,
  meridian_name VARCHAR(32),
  location TEXT,
  indications JSONB,
  contraindications JSONB,
  review_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_acupoint_review_check
    CHECK (review_status IN ('DRAFT', 'APPROVED', 'REJECTED')),
  CONSTRAINT knowledge_acupoint_code_unique UNIQUE (release_id, code)
);

CREATE TABLE knowledge_ingestion_audit (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  release_id UUID,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  dataset_id VARCHAR(64),
  content_sha256 CHAR(64),
  row_count INTEGER,
  failure_code VARCHAR(64),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_ingestion_audit_event_check
    CHECK (event_type IN (
      'KNOWLEDGE_RELEASE_IMPORTED',
      'KNOWLEDGE_RELEASE_STAGED',
      'KNOWLEDGE_RELEASE_ACTIVATED',
      'KNOWLEDGE_RELEASE_SUPERSEDED',
      'KNOWLEDGE_RELEASE_REVOKED',
      'KNOWLEDGE_RELEASE_REVIEWED',
      'KNOWLEDGE_RELEASE_IMPORT_FAILED',
      'KNOWLEDGE_RELEASE_ACTIVATE_FAILED'
    ))
);

CREATE INDEX knowledge_ingestion_audit_recorded_idx
  ON knowledge_ingestion_audit (recorded_at, event_type);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE knowledge_ingestion_audit;
-- DROP TABLE knowledge_acupoint;
-- DROP TABLE knowledge_tcm_diagnosis_code;
-- DROP TABLE knowledge_classic_text;
-- DROP TABLE knowledge_tcm_formula;
-- DROP TABLE knowledge_reference_drug;
-- DROP TABLE knowledge_ingestion_release;
