-- ACI-0484 slice B additive: extend clinic adoption catalog_kind to
-- PLATFORM_PRODUCT_INSTRUCTION. Preserve 0081-0087 bytes. No backfill ADOPTED.
-- No startup DDL. Data impact: constraint only; empty PRODUCT decision/audit/
-- receipt rows appear only after explicit physician decide.
-- Rollback preference: stop product entry / unload business successor; retain
-- extended constraint and any PRODUCT decision/audit/receipt. Restore prior
-- three-kind constraint only after confirming zero PRODUCT history rows.
-- Never delete, relocate, or rewrite audit to accommodate rollback.

ALTER TABLE clinic_platform_source_adoption
  DROP CONSTRAINT IF EXISTS clinic_platform_source_adoption_catalog_kind_chk;

ALTER TABLE clinic_platform_source_adoption
  ADD CONSTRAINT clinic_platform_source_adoption_catalog_kind_chk
  CHECK (catalog_kind IN (
    'PLATFORM_PHARMACOPOEIA',
    'PLATFORM_OFFICIAL_GUIDANCE',
    'PLATFORM_CLASSIC',
    'PLATFORM_PRODUCT_INSTRUCTION'
  ));
