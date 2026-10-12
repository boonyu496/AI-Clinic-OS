-- ACI-0367: new scoped reference layer; never alters global historical 0045/0046.
-- No historical rows are copied or activated. Rollback: disable the new endpoints;
-- retain the tables and append-only receipts for audit, do not drop business history.
CREATE TABLE scoped_diagnosis_catalog_releases (
  tenant_id text NOT NULL, clinic_id text NOT NULL, id uuid NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  preview_sha256 text NOT NULL CHECK (preview_sha256 ~ '^[a-f0-9]{64}$'),
  dataset_version text NOT NULL, preview jsonb NOT NULL,
  status text NOT NULL DEFAULT 'STAGED' CHECK (status = 'STAGED'),
  review_status text NOT NULL DEFAULT 'DRAFT' CHECK (review_status IN ('DRAFT','APPROVED','REJECTED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  imported_by text NOT NULL, imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_by text, reviewed_at timestamptz, review_reason text, source_use_receipt jsonb,
  PRIMARY KEY (tenant_id, clinic_id, id), UNIQUE (tenant_id, clinic_id, source_sha256),
  CHECK ((review_status = 'DRAFT' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_reason IS NULL AND source_use_receipt IS NULL AND version = 1)
    OR (review_status IN ('APPROVED','REJECTED') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND length(trim(review_reason)) > 0 AND version = 2)),
  CHECK (review_status <> 'APPROVED' OR (source_use_receipt IS NOT NULL AND jsonb_typeof(source_use_receipt) = 'object')),
  CHECK (review_status <> 'REJECTED' OR source_use_receipt IS NULL)
);
CREATE TABLE scoped_diagnosis_catalog_audit (
  tenant_id text NOT NULL, clinic_id text NOT NULL, id uuid PRIMARY KEY,
  actor_id text NOT NULL, actor_role text NOT NULL, action text NOT NULL,
  release_id uuid, correlation_id text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_key_hash text, fingerprint text, result jsonb NOT NULL,
  UNIQUE (tenant_id, clinic_id, operation_key_hash),
  CHECK ((operation_key_hash IS NULL AND fingerprint IS NULL) OR
    (operation_key_hash ~ '^[a-f0-9]{64}$' AND fingerprint ~ '^[a-f0-9]{64}$'))
);
CREATE FUNCTION guard_scoped_diagnosis_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'SCOPED_CATALOG_IMMUTABLE'; END IF;
  IF OLD.review_status <> 'DRAFT' OR NEW.review_status = 'DRAFT' OR
    ROW(NEW.tenant_id, NEW.clinic_id, NEW.id, NEW.source_sha256, NEW.preview_sha256, NEW.dataset_version, NEW.preview, NEW.status, NEW.imported_by, NEW.imported_at)
    IS DISTINCT FROM ROW(OLD.tenant_id, OLD.clinic_id, OLD.id, OLD.source_sha256, OLD.preview_sha256, OLD.dataset_version, OLD.preview, OLD.status, OLD.imported_by, OLD.imported_at)
  THEN RAISE EXCEPTION 'SCOPED_CATALOG_IMMUTABLE'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scoped_diagnosis_release_immutable BEFORE UPDATE OR DELETE ON scoped_diagnosis_catalog_releases
FOR EACH ROW EXECUTE FUNCTION guard_scoped_diagnosis_release();
CREATE FUNCTION guard_scoped_diagnosis_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'SCOPED_CATALOG_AUDIT_APPEND_ONLY'; END $$;
CREATE TRIGGER scoped_diagnosis_audit_append_only BEFORE UPDATE OR DELETE ON scoped_diagnosis_catalog_audit
FOR EACH ROW EXECUTE FUNCTION guard_scoped_diagnosis_audit();
