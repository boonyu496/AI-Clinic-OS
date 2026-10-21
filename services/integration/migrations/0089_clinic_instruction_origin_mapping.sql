-- ACI-0486 C1 additive: clinic instruction → PLATFORM_PRODUCT_INSTRUCTION
-- authoritative origin mapping (identity confirmation only).
-- Ownership: tenant_id + clinic_id scoped. No patient/encounter rows.
-- No backfill. No automatic hash/drugCode/name binding.
-- Data impact: empty current projection + append-only audit + operation receipt.
-- Preserve 0081-0088 bytes; no startup DDL.
-- Rollback preference: stop mapping routes/unload store; retain rows/audit/receipts.
-- Never delete history to fit older schema.

CREATE OR REPLACE FUNCTION guard_clinic_instruction_origin_mapping_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'CLINIC_INSTRUCTION_ORIGIN_MAPPING_IMMUTABLE';
END;
$$;

CREATE TABLE IF NOT EXISTS clinic_instruction_origin_mapping (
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
  ALTER TABLE clinic_instruction_origin_mapping
    ADD CONSTRAINT clinic_instruction_origin_mapping_status_chk
    CHECK (status IN ('BOUND', 'REVOKED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS clinic_instruction_origin_mapping_scope_idx
  ON clinic_instruction_origin_mapping (
    tenant_id,
    clinic_id,
    knowledge_release_id
  );

CREATE TABLE IF NOT EXISTS clinic_instruction_origin_mapping_audit (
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
  practitioner_reference text NULL,
  actor_id text NOT NULL,
  operation_id text NULL,
  payload_hash text NULL,
  correlation_id text NOT NULL,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clinic_instruction_origin_mapping_audit_scope_idx
  ON clinic_instruction_origin_mapping_audit (
    tenant_id,
    clinic_id,
    knowledge_release_id,
    instruction_id,
    created_at
  );

CREATE TRIGGER clinic_instruction_origin_mapping_audit_append_only
  BEFORE UPDATE OR DELETE ON clinic_instruction_origin_mapping_audit
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_instruction_origin_mapping_immutable();

CREATE TABLE IF NOT EXISTS clinic_instruction_origin_mapping_operation_receipt (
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

CREATE TRIGGER clinic_instruction_origin_mapping_operation_receipt_append_only
  BEFORE UPDATE OR DELETE ON clinic_instruction_origin_mapping_operation_receipt
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_instruction_origin_mapping_immutable();
