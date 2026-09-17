-- WP-3.1 clinic-scoped knowledge retrieval index.
-- Derived from 0048 ACTIVE+APPROVED identity rows. Not a patient record,
-- not L4 candidates, and not a second clinical store. Do not persist
-- patient notes, identity numbers, or classic/label full text.
-- Embeddings are JSONB float arrays so hosts without pgvector can migrate.
-- Application code computes cosine similarity. ivfflat/pgvector remains an
-- additive later migration when the extension is present on the host; this
-- is not OpenSearch or Neo4j.
-- Rollback before shared-environment acceptance only:
--   DROP TABLE IF EXISTS knowledge_retrieval_chunk;
-- 0051 has not been applied to a shared environment.

CREATE TABLE knowledge_retrieval_chunk (
  id VARCHAR(256) PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  release_id UUID NOT NULL,
  evidence_id VARCHAR(256) NOT NULL,
  chunk_id VARCHAR(256) NOT NULL,
  knowledge_domain VARCHAR(64) NOT NULL,
  identity_kind VARCHAR(32) NOT NULL,
  code VARCHAR(256) NOT NULL,
  display_name VARCHAR(256) NOT NULL,
  snippet VARCHAR(512) NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  document_version VARCHAR(64) NOT NULL,
  original_source VARCHAR(256) NOT NULL,
  embedding_json JSONB,
  embedding_model VARCHAR(128),
  embedding_dimension INTEGER,
  is_patient_record BOOLEAN NOT NULL DEFAULT FALSE,
  is_l4_candidate BOOLEAN NOT NULL DEFAULT FALSE,
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_retrieval_chunk_scope_unique
    UNIQUE (tenant_id, clinic_id, evidence_id),
  CONSTRAINT knowledge_retrieval_chunk_patient_check
    CHECK (is_patient_record = FALSE),
  CONSTRAINT knowledge_retrieval_chunk_l4_check
    CHECK (is_l4_candidate = FALSE),
  CONSTRAINT knowledge_retrieval_chunk_kind_check
    CHECK (identity_kind IN (
      'drug',
      'herb',
      'formula',
      'classic',
      'diagnosis',
      'acupoint'
    )),
  CONSTRAINT knowledge_retrieval_chunk_domain_check
    CHECK (knowledge_domain IN (
      'KB-OFFICIAL-CLINICAL',
      'KB-DRUG-OFFICIAL',
      'KB-PHARMACOPOEIA-CN',
      'KB-TCM-OFFICIAL',
      'KB-TCM-CLASSICS',
      'KB-TCM-SCHOOL',
      'KB-CLINIC-INTERNAL',
      'KB-SYNTHETIC-TEST'
    )),
  CONSTRAINT knowledge_retrieval_chunk_release_fk
    FOREIGN KEY (release_id, tenant_id, clinic_id)
    REFERENCES knowledge_ingestion_release (id, tenant_id, clinic_id)
);

CREATE INDEX knowledge_retrieval_chunk_scope_idx
  ON knowledge_retrieval_chunk (tenant_id, clinic_id, knowledge_domain);
