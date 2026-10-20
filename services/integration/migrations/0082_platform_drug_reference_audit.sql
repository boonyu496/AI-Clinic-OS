-- ACI-0478 R2 additive migration (do not rewrite 0081).
-- Adds platform instruction version metadata, durable operation columns, and append-only audit.
-- Data impact: existing 31 identity rows stay DRAFT with null instruction_text (no fabricated body).
-- Rollback (where practical): drop new audit table/indexes and new columns; never delete historical call rows.

ALTER TABLE platform_drug_reference
  ADD COLUMN IF NOT EXISTS knowledge_scope text NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT 'PRODUCT_INSTRUCTION',
  ADD COLUMN IF NOT EXISTS version_label text NULL,
  ADD COLUMN IF NOT EXISTS instruction_text text NULL,
  ADD COLUMN IF NOT EXISTS license_status text NOT NULL DEFAULT 'MISSING',
  ADD COLUMN IF NOT EXISTS valid_until timestamptz NULL,
  ADD COLUMN IF NOT EXISTS publication_status text NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'UNREVIEWED';

DO $$
BEGIN
  ALTER TABLE platform_drug_reference
    ADD CONSTRAINT platform_drug_reference_knowledge_scope_chk
    CHECK (knowledge_scope = 'PLATFORM');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_drug_reference
    ADD CONSTRAINT platform_drug_reference_source_kind_chk
    CHECK (source_kind IN (
      'PHARMACOPOEIA',
      'OFFICIAL_GUIDANCE',
      'CLASSIC',
      'PRODUCT_INSTRUCTION',
      'UNKNOWN'
    ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_drug_reference
    ADD CONSTRAINT platform_drug_reference_license_status_chk
    CHECK (license_status IN ('MISSING', 'AUTHORIZED', 'EXPIRED', 'UNKNOWN'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_drug_reference
    ADD CONSTRAINT platform_drug_reference_publication_status_chk
    CHECK (publication_status IN (
      'DRAFT',
      'APPROVED',
      'ACTIVE',
      'SUPERSEDED',
      'REVOKED'
    ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_drug_reference
    ADD CONSTRAINT platform_drug_reference_review_status_chk
    CHECK (review_status IN ('UNREVIEWED', 'APPROVED', 'REJECTED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE platform_drug_reference_read
  ADD COLUMN IF NOT EXISTS operation_id text NULL,
  ADD COLUMN IF NOT EXISTS actor_id text NULL,
  ADD COLUMN IF NOT EXISTS practitioner_reference text NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL,
  ADD COLUMN IF NOT EXISTS payload_hash text NULL,
  ADD COLUMN IF NOT EXISTS version_label text NULL,
  ADD COLUMN IF NOT EXISTS clinically_usable boolean NULL;

CREATE UNIQUE INDEX IF NOT EXISTS platform_drug_reference_read_operation_uq
  ON platform_drug_reference_read (tenant_id, clinic_id, operation_id)
  WHERE operation_id IS NOT NULL;

ALTER TABLE clinic_drug_regimen_overlay
  ADD COLUMN IF NOT EXISTS operation_id text NULL,
  ADD COLUMN IF NOT EXISTS actor_id text NULL,
  ADD COLUMN IF NOT EXISTS practitioner_reference text NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL,
  ADD COLUMN IF NOT EXISTS payload_hash text NULL,
  ADD COLUMN IF NOT EXISTS platform_version_label text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS clinic_drug_regimen_overlay_operation_uq
  ON clinic_drug_regimen_overlay (tenant_id, clinic_id, operation_id)
  WHERE operation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS platform_drug_reference_audit (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  operation_id text NOT NULL,
  action text NOT NULL,
  reference_id text NULL,
  actor_id text NOT NULL,
  practitioner_reference text NOT NULL,
  encounter_id text NULL,
  payload_hash text NOT NULL,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_drug_reference_audit_scope_op_idx
  ON platform_drug_reference_audit (tenant_id, clinic_id, operation_id, created_at);

CREATE TRIGGER platform_drug_reference_audit_append_only
  BEFORE UPDATE OR DELETE ON platform_drug_reference_audit
  FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();
