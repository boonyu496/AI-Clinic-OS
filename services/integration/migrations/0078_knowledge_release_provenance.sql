-- ACI-0327 additive provenance. Legacy rows retain NULL (unverified), no false backfill.
-- Deploy with the successor application; retain old releases for historical reproduction.
ALTER TABLE knowledge_source_catalog ADD COLUMN license_reference text;
ALTER TABLE knowledge_source_catalog ADD COLUMN reviewed_at timestamptz;
ALTER TABLE knowledge_ingestion_release ADD COLUMN source_provenance jsonb;
ALTER TABLE knowledge_ingestion_audit ADD COLUMN resource_id text;
ALTER TABLE knowledge_reference_drug_instruction ADD COLUMN manufacturer text;
ALTER TABLE knowledge_reference_drug_instruction ADD COLUMN imported_by text;
ALTER TABLE knowledge_reference_drug_instruction ADD COLUMN reviewed_by text;
ALTER TABLE knowledge_reference_drug_instruction ADD COLUMN reviewed_at timestamptz;
ALTER TABLE knowledge_reference_drug_instruction ADD COLUMN source_file_sha256 text
  CHECK (source_file_sha256 IS NULL OR source_file_sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE knowledge_ingestion_release ADD CONSTRAINT knowledge_source_provenance_object
  CHECK (source_provenance IS NULL OR jsonb_typeof(source_provenance) = 'object');

-- Evidence belongs to the immutable import, not a later caller supplied review command.
CREATE FUNCTION preserve_knowledge_release_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.source_kind, NEW.license_kind, NEW.content_sha256, NEW.source_url,
         NEW.source_revision, NEW.version_label, NEW.source_provenance, NEW.imported_by)
     IS DISTINCT FROM
     ROW(OLD.source_kind, OLD.license_kind, OLD.content_sha256, OLD.source_url,
         OLD.source_revision, OLD.version_label, OLD.source_provenance, OLD.imported_by) THEN
    RAISE EXCEPTION 'KNOWLEDGE_SOURCE_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER knowledge_release_source_immutable BEFORE UPDATE ON knowledge_ingestion_release
  FOR EACH ROW EXECUTE FUNCTION preserve_knowledge_release_source();

-- Rollback (only before accepting/writing successor provenance, with a protected backup):
-- DROP TRIGGER knowledge_release_source_immutable ON knowledge_ingestion_release;
-- DROP FUNCTION preserve_knowledge_release_source();
-- ALTER TABLE knowledge_ingestion_release DROP CONSTRAINT knowledge_source_provenance_object;
-- ALTER TABLE knowledge_source_catalog DROP COLUMN license_reference;
-- ALTER TABLE knowledge_source_catalog DROP COLUMN reviewed_at;
-- ALTER TABLE knowledge_ingestion_release DROP COLUMN source_provenance;
-- ALTER TABLE knowledge_ingestion_audit DROP COLUMN resource_id;
-- ALTER TABLE knowledge_reference_drug_instruction DROP COLUMN manufacturer;
-- ALTER TABLE knowledge_reference_drug_instruction DROP COLUMN imported_by;
-- ALTER TABLE knowledge_reference_drug_instruction DROP COLUMN reviewed_by;
-- ALTER TABLE knowledge_reference_drug_instruction DROP COLUMN reviewed_at;
-- ALTER TABLE knowledge_reference_drug_instruction DROP COLUMN source_file_sha256;
-- Once successor data exists, prefer forward correction; old app drops these safety checks.
