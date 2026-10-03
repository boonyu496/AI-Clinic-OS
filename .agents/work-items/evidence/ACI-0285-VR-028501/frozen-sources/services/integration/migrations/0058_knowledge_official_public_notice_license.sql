-- ACI-0236: allow official public-policy notice license on knowledge releases.
-- Additive. Do not rewrite 0048.
-- Rollback before shared-environment acceptance:
-- restore the 0048 knowledge_ingestion_release_license_check values.

ALTER TABLE knowledge_ingestion_release
  DROP CONSTRAINT knowledge_ingestion_release_license_check;

ALTER TABLE knowledge_ingestion_release
  ADD CONSTRAINT knowledge_ingestion_release_license_check
  CHECK (license_kind IN (
    'SYNTHETIC_TEST_ONLY',
    'FIRST_PARTY_CLINIC_AUTHORED',
    'FIRST_PARTY_LICENSED',
    'NOT_LICENSED_FOR_REDISTRIBUTION',
    'OPEN_SOURCE',
    'PUBLIC_DOMAIN',
    'NMPA_PUBLIC_QUERY',
    'OFFICIAL_PUBLIC_NOTICE'
  ));
