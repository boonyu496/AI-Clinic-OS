-- ACI-0488 C2 additive: clinic physician-confirmed structured ICD clinical scope
-- for a specific clinic knowledge instruction identity (not platform-tuple-only).
-- Ownership: tenant_id + clinic_id scoped. No patient/encounter rows.
-- No backfill. No automatic inheritance across rebind/review drift.
-- Data impact: empty current projection + append-only audit + operation receipt.
-- Preserve 0081-0089 bytes; no startup DDL.
-- Rollback preference: stop scope routes/unload store; retain rows/audit/receipts.

CREATE OR REPLACE FUNCTION guard_clinic_product_instruction_clinical_scope_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'CLINIC_PRODUCT_INSTRUCTION_CLINICAL_SCOPE_IMMUTABLE';
END;
$$;

CREATE TABLE IF NOT EXISTS clinic_product_instruction_clinical_scope (
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  knowledge_release_id uuid NOT NULL,
  instruction_id uuid NOT NULL,
  status text NOT NULL,
  revision integer NOT NULL DEFAULT 0
    CHECK (revision >= 0),
  catalog_kind text NOT NULL
    CHECK (catalog_kind = 'PLATFORM_PRODUCT_INSTRUCTION'),
  source_id text NOT NULL,
  version_id text NOT NULL,
  content_sha256 text NOT NULL
    CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  mapping_revision integer NOT NULL
    CHECK (mapping_revision >= 1),
  instruction_structured_content_sha256 text NOT NULL
    CHECK (instruction_structured_content_sha256 ~ '^[a-f0-9]{64}$'),
  reviewed_by text NOT NULL,
  reviewed_at timestamptz NOT NULL,
  indication_icd10_codes jsonb NOT NULL,
  scope_payload_sha256 text NOT NULL
    CHECK (scope_payload_sha256 ~ '^[a-f0-9]{64}$'),
  practitioner_reference text NOT NULL,
  actor_id text NOT NULL,
  decided_at timestamptz NOT NULL,
  correlation_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (
    tenant_id,
    clinic_id,
    knowledge_release_id,
    instruction_id
  )
);

DO $$
BEGIN
  ALTER TABLE clinic_product_instruction_clinical_scope
    ADD CONSTRAINT clinic_product_instruction_clinical_scope_status_chk
    CHECK (status IN ('CONFIRMED', 'REVOKED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS clinic_product_instruction_clinical_scope_scope_idx
  ON clinic_product_instruction_clinical_scope (
    tenant_id,
    clinic_id,
    knowledge_release_id
  );

CREATE TABLE IF NOT EXISTS clinic_product_instruction_clinical_scope_audit (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  knowledge_release_id uuid NOT NULL,
  instruction_id uuid NOT NULL,
  action text NOT NULL,
  from_status text NULL,
  to_status text NULL,
  from_revision integer NULL,
  to_revision integer NULL,
  decision text NULL,
  catalog_kind text NULL,
  source_id text NULL,
  version_id text NULL,
  content_sha256 text NULL,
  mapping_revision integer NULL,
  instruction_structured_content_sha256 text NULL,
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  indication_icd10_codes jsonb NULL,
  scope_payload_sha256 text NULL,
  practitioner_reference text NULL,
  actor_id text NOT NULL,
  operation_id text NULL,
  payload_hash text NULL,
  correlation_id text NOT NULL,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clinic_product_instruction_clinical_scope_audit_scope_idx
  ON clinic_product_instruction_clinical_scope_audit (
    tenant_id,
    clinic_id,
    knowledge_release_id,
    instruction_id,
    created_at
  );

CREATE TRIGGER clinic_product_instruction_clinical_scope_audit_append_only
  BEFORE UPDATE OR DELETE ON clinic_product_instruction_clinical_scope_audit
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_product_instruction_clinical_scope_immutable();

CREATE TABLE IF NOT EXISTS clinic_product_instruction_clinical_scope_operation_receipt (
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

CREATE TRIGGER clinic_product_instruction_clinical_scope_operation_receipt_append_only
  BEFORE UPDATE OR DELETE ON clinic_product_instruction_clinical_scope_operation_receipt
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_product_instruction_clinical_scope_immutable();
