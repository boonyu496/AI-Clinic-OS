-- ACI-0218 data impact: new empty tenant/clinic-scoped knowledge source
-- catalog of provenance metadata only. This is the knowledge layer, not a
-- patient record and not a second pharmacopeia. Historical rows: none;
-- table starts empty. Do not backfill copyrighted document bodies.
CREATE TABLE knowledge_source_catalog (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  knowledge_domain VARCHAR(64) NOT NULL,
  source_kind VARCHAR(32) NOT NULL,
  title VARCHAR(256) NOT NULL,
  publisher VARCHAR(256) NOT NULL,
  version VARCHAR(64) NOT NULL,
  publication_date DATE,
  effective_date DATE,
  expiry_date TIMESTAMPTZ,
  applicability VARCHAR(512) NOT NULL,
  license_kind VARCHAR(64) NOT NULL,
  source_url VARCHAR(512),
  archive_reference VARCHAR(256),
  chapter VARCHAR(128),
  page_or_paragraph VARCHAR(128),
  reviewer VARCHAR(128),
  document_status VARCHAR(16) NOT NULL,
  checksum VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_source_catalog_kind_check
    CHECK (source_kind IN (
      'OFFICIAL',
      'CLASSIC',
      'SCHOOL_OF_THOUGHT',
      'INTERNAL',
      'PATIENT_EDUCATION',
      'SYNTHETIC_TEST_ONLY'
    )),
  CONSTRAINT knowledge_source_catalog_status_check
    CHECK (document_status IN ('PUBLISHED', 'SUPERSEDED', 'REVOKED')),
  CONSTRAINT knowledge_source_catalog_license_check
    CHECK (license_kind IN (
      'SYNTHETIC_TEST_ONLY',
      'FIRST_PARTY_LICENSED',
      'NOT_LICENSED_FOR_REDISTRIBUTION'
    ))
);

CREATE INDEX knowledge_source_catalog_scope_idx
  ON knowledge_source_catalog (tenant_id, clinic_id, knowledge_domain);

CREATE TABLE knowledge_source_catalog_audit (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  source_id UUID,
  failure_code VARCHAR(64),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX knowledge_source_catalog_audit_scope_idx
  ON knowledge_source_catalog_audit (tenant_id, clinic_id, recorded_at);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE knowledge_source_catalog_audit;
-- DROP TABLE knowledge_source_catalog;
