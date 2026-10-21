-- ACI-0482 slice A additive: clinic adoption of platform catalog sources
-- (PHARMACOPOEIA / OFFICIAL_GUIDANCE / CLASSIC versions only).
-- Ownership: clinic decision state scoped by tenant_id + clinic_id.
-- No patient rows. No backfill ADOPTED. Missing row is PENDING revision 0.
-- Data impact: empty current-state + append-only audit + durable operation receipt.
-- Rollback (where practical): stop routes/unload store; DROP new tables/triggers/
-- function only after confirming no retained audit need; never rewrite 0081-0086
-- or delete platform source / clinical history. Prefer retain rows over hard delete.
-- Preserve accepted migrations/schema bytes; no startup DDL.

CREATE OR REPLACE FUNCTION guard_clinic_platform_source_adoption_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'CLINIC_PLATFORM_SOURCE_ADOPTION_IMMUTABLE';
END;
$$;

CREATE TABLE IF NOT EXISTS clinic_platform_source_adoption (
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  catalog_kind text NOT NULL,
  source_id text NOT NULL,
  version_id text NOT NULL,
  content_sha256 text NOT NULL
    CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'PENDING',
  revision integer NOT NULL DEFAULT 0
    CHECK (revision >= 0),
  applicability text NOT NULL,
  decision_note text NULL,
  practitioner_reference text NULL,
  actor_id text NULL,
  decided_at timestamptz NULL,
  correlation_id text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (
    tenant_id,
    clinic_id,
    catalog_kind,
    source_id,
    version_id,
    content_sha256
  )
);

DO $$
BEGIN
  ALTER TABLE clinic_platform_source_adoption
    ADD CONSTRAINT clinic_platform_source_adoption_catalog_kind_chk
    CHECK (catalog_kind IN (
      'PLATFORM_PHARMACOPOEIA',
      'PLATFORM_OFFICIAL_GUIDANCE',
      'PLATFORM_CLASSIC'
    ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE clinic_platform_source_adoption
    ADD CONSTRAINT clinic_platform_source_adoption_status_chk
    CHECK (status IN ('PENDING', 'ADOPTED', 'REJECTED', 'REVOKED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS clinic_platform_source_adoption_scope_idx
  ON clinic_platform_source_adoption (tenant_id, clinic_id, catalog_kind);

CREATE TABLE IF NOT EXISTS clinic_platform_source_adoption_audit (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  catalog_kind text NOT NULL,
  source_id text NOT NULL,
  version_id text NOT NULL,
  content_sha256 text NOT NULL,
  action text NOT NULL,
  from_status text NULL,
  to_status text NULL,
  from_revision integer NULL,
  to_revision integer NULL,
  decision text NULL,
  applicability text NULL,
  decision_note text NULL,
  practitioner_reference text NULL,
  actor_id text NOT NULL,
  operation_id text NULL,
  payload_hash text NULL,
  correlation_id text NOT NULL,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clinic_platform_source_adoption_audit_scope_idx
  ON clinic_platform_source_adoption_audit (
    tenant_id,
    clinic_id,
    catalog_kind,
    source_id,
    version_id,
    created_at
  );

CREATE TRIGGER clinic_platform_source_adoption_audit_append_only
  BEFORE UPDATE OR DELETE ON clinic_platform_source_adoption_audit
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_platform_source_adoption_immutable();

CREATE TABLE IF NOT EXISTS clinic_platform_source_adoption_operation_receipt (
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

CREATE TRIGGER clinic_platform_source_adoption_operation_receipt_append_only
  BEFORE UPDATE OR DELETE ON clinic_platform_source_adoption_operation_receipt
  FOR EACH ROW EXECUTE FUNCTION guard_clinic_platform_source_adoption_immutable();
