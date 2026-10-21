-- ACI-0479 additive: PLATFORM pharmacopoeia / official guidance / classic provenance catalog.
-- Ownership: Knowledge layer PLATFORM scope. No tenant_id/clinic_id on source rows.
-- No clinical tenant fabrication. No private clinic source migration. No published seed rows.
-- Data impact: empty immutable version table + append-only invalidation + append-only access audit.
-- Rollback (where practical): drop new tables/triggers/function; never delete historical audit once written.
-- Preserve 0037/0048/0059/0078/0081-0085 bytes and accepted clinic validators.

CREATE OR REPLACE FUNCTION guard_platform_knowledge_source_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'PLATFORM_KNOWLEDGE_SOURCE_IMMUTABLE';
END;
$$;

CREATE TABLE IF NOT EXISTS platform_knowledge_source_version (
  version_id text PRIMARY KEY,
  source_id text NOT NULL,
  source_kind text NOT NULL,
  title text NOT NULL,
  publisher text NOT NULL,
  version_label text NOT NULL,
  effective_date date NULL,
  valid_until timestamptz NULL,
  applicability text NOT NULL,
  content_sha256 text NULL
    CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  chapter text NULL,
  page_or_paragraph text NULL,
  source_url text NULL,
  license_kind text NULL,
  license_scope text NOT NULL DEFAULT 'UNKNOWN',
  license_reference text NULL,
  license_status text NOT NULL DEFAULT 'MISSING',
  review_status text NOT NULL DEFAULT 'UNREVIEWED',
  publication_status text NOT NULL DEFAULT 'DRAFT',
  imported_by text NULL,
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  is_synthetic_test_only boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, version_label)
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_knowledge_source_version_source_sha_uq
  ON platform_knowledge_source_version (source_id, content_sha256)
  WHERE content_sha256 IS NOT NULL;

DO $$
BEGIN
  ALTER TABLE platform_knowledge_source_version
    ADD CONSTRAINT platform_knowledge_source_version_kind_chk
    CHECK (source_kind IN (
      'PHARMACOPOEIA',
      'OFFICIAL_GUIDANCE',
      'CLASSIC'
    ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_knowledge_source_version
    ADD CONSTRAINT platform_knowledge_source_version_license_scope_chk
    CHECK (license_scope IN ('PLATFORM_SHARED', 'CLINIC_ONLY', 'UNKNOWN'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_knowledge_source_version
    ADD CONSTRAINT platform_knowledge_source_version_license_status_chk
    CHECK (license_status IN ('MISSING', 'AUTHORIZED', 'EXPIRED', 'UNKNOWN'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE platform_knowledge_source_version
    ADD CONSTRAINT platform_knowledge_source_version_publication_status_chk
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
  ALTER TABLE platform_knowledge_source_version
    ADD CONSTRAINT platform_knowledge_source_version_review_status_chk
    CHECK (review_status IN ('UNREVIEWED', 'APPROVED', 'REJECTED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS platform_knowledge_source_version_kind_created_idx
  ON platform_knowledge_source_version (source_kind, created_at DESC);

CREATE TRIGGER platform_knowledge_source_version_immutable
  BEFORE UPDATE OR DELETE ON platform_knowledge_source_version
  FOR EACH ROW EXECUTE FUNCTION guard_platform_knowledge_source_immutable();

CREATE TABLE IF NOT EXISTS platform_knowledge_source_invalidation_event (
  id uuid PRIMARY KEY,
  source_id text NOT NULL,
  version_id text NOT NULL
    REFERENCES platform_knowledge_source_version (version_id),
  event_kind text NOT NULL,
  reason text NOT NULL,
  effective_at timestamptz NOT NULL,
  actor_id text NOT NULL,
  successor_version_id text NULL
    REFERENCES platform_knowledge_source_version (version_id),
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE platform_knowledge_source_invalidation_event
    ADD CONSTRAINT platform_knowledge_source_invalidation_event_kind_chk
    CHECK (event_kind IN ('REVOKED', 'LICENSE_INVALIDATED', 'SUPERSEDED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS platform_knowledge_source_invalidation_version_effective_idx
  ON platform_knowledge_source_invalidation_event (
    version_id,
    effective_at ASC,
    created_at ASC
  );

CREATE TRIGGER platform_knowledge_source_invalidation_event_append_only
  BEFORE UPDATE OR DELETE ON platform_knowledge_source_invalidation_event
  FOR EACH ROW EXECUTE FUNCTION guard_platform_knowledge_source_immutable();

CREATE TABLE IF NOT EXISTS platform_knowledge_source_access_audit (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  actor_id text NOT NULL,
  source_id text NULL,
  version_id text NULL,
  result text NOT NULL,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_knowledge_source_access_audit_scope_idx
  ON platform_knowledge_source_access_audit (
    tenant_id,
    clinic_id,
    created_at DESC
  );

CREATE TRIGGER platform_knowledge_source_access_audit_append_only
  BEFORE UPDATE OR DELETE ON platform_knowledge_source_access_audit
  FOR EACH ROW EXECUTE FUNCTION guard_platform_knowledge_source_immutable();
