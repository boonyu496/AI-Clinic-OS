-- ACI-0478 F04/F05 additive: immutable per-identity instruction versions + operation receipts.
-- Preserve 0081/0082 bytes. No public clinical tenant. No publication permission grants.
-- Data impact: new empty version/receipt tables; read rows gain optional version pins.
-- Rollback: drop new tables/columns; never rewrite historical receipts or version rows.

CREATE TABLE IF NOT EXISTS platform_drug_instruction_version (
  version_id text PRIMARY KEY,
  reference_id text NOT NULL REFERENCES platform_drug_reference(reference_id),
  version_label text NOT NULL,
  source_kind text NOT NULL,
  instruction_text text NULL,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  source_uri text NULL,
  source_locator text NULL,
  license_kind text NOT NULL,
  license_status text NOT NULL,
  valid_until timestamptz NULL,
  review_status text NOT NULL,
  publication_status text NOT NULL,
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reference_id, version_label),
  UNIQUE (reference_id, content_sha256)
);

DO $$
BEGIN
  ALTER TABLE platform_drug_instruction_version
    ADD CONSTRAINT platform_drug_instruction_version_source_kind_chk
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
  ALTER TABLE platform_drug_instruction_version
    ADD CONSTRAINT platform_drug_instruction_version_license_status_chk
    CHECK (license_status IN ('MISSING', 'AUTHORIZED', 'EXPIRED', 'UNKNOWN'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_drug_instruction_version
    ADD CONSTRAINT platform_drug_instruction_version_publication_status_chk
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
  ALTER TABLE platform_drug_instruction_version
    ADD CONSTRAINT platform_drug_instruction_version_review_status_chk
    CHECK (review_status IN ('UNREVIEWED', 'APPROVED', 'REJECTED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TRIGGER platform_drug_instruction_version_immutable
  BEFORE UPDATE OR DELETE ON platform_drug_instruction_version
  FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();

ALTER TABLE platform_drug_reference_read
  ADD COLUMN IF NOT EXISTS version_id text NULL,
  ADD COLUMN IF NOT EXISTS pinned_content_sha256 text NULL;

CREATE TABLE IF NOT EXISTS platform_drug_reference_operation_receipt (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  operation_id text NOT NULL,
  action text NOT NULL,
  actor_id text NOT NULL,
  payload_hash text NOT NULL,
  result_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, clinic_id, operation_id, action)
);

CREATE TRIGGER platform_drug_reference_operation_receipt_append_only
  BEFORE UPDATE OR DELETE ON platform_drug_reference_operation_receipt
  FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();

CREATE INDEX IF NOT EXISTS platform_drug_instruction_version_ref_created_idx
  ON platform_drug_instruction_version (reference_id, created_at DESC);
