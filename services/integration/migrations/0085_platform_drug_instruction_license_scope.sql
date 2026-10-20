-- ACI-0478 F09 additive: independent platform license scope + license reference.
-- Preserve 0081-0084 bytes. source_locator remains page/chapter location only.
-- Missing / UNKNOWN / CLINIC_ONLY must not authorize platform clinical distribution.
-- Rollback: drop these columns only; never rewrite historical version rows.

ALTER TABLE platform_drug_instruction_version
  ADD COLUMN IF NOT EXISTS license_scope text NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN IF NOT EXISTS license_reference text NULL;

DO $$
BEGIN
  ALTER TABLE platform_drug_instruction_version
    ADD CONSTRAINT platform_drug_instruction_version_license_scope_chk
    CHECK (license_scope IN ('PLATFORM_SHARED', 'CLINIC_ONLY', 'UNKNOWN'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
