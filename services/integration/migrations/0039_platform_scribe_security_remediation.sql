-- ACI-0225: close platform/scribe deployment blockers.
-- Data impact:
--   * legacy clinic rows stay ACTIVE to avoid interrupting existing clinics,
--     but are explicitly marked unverified and no longer claim verified refs;
--   * existing unbound platform secrets become runtime-unavailable until
--     re-entered under encryption context version 1;
--   * deletion retry leases support safe multi-instance retention workers.
-- Rollback is application-first and fail-closed. Do not roll back to code
-- without the lifecycle guard while a managed clinic is non-ACTIVE. These
-- append-only audit and security metadata columns are intentionally retained.

ALTER TABLE platform_clinic_registry
  ADD COLUMN binding_provenance VARCHAR(48) NOT NULL
    DEFAULT 'PLATFORM_MANAGED_UNVERIFIED'
    CHECK (binding_provenance IN (
      'PLATFORM_MANAGED_UNVERIFIED',
      'PLATFORM_VERIFIED',
      'LEGACY_UNVERIFIED'
    ));

ALTER TABLE platform_provider_secret
  ADD COLUMN encryption_context_version SMALLINT NOT NULL DEFAULT 0
    CHECK (encryption_context_version IN (0, 1));

ALTER TABLE clinical_scribe_audio_object
  ADD COLUMN encryption_context_version SMALLINT NOT NULL DEFAULT 1
    CHECK (encryption_context_version = 1);

ALTER TABLE clinical_scribe_session
  ADD COLUMN deletion_claimed_at TIMESTAMPTZ,
  ADD COLUMN deletion_retry_after TIMESTAMPTZ;

CREATE INDEX clinical_scribe_deletion_retry_idx
  ON clinical_scribe_session(deletion_retry_after, expires_at)
  WHERE storage_state = 'DELETION_PENDING';

UPDATE platform_clinic_registry
SET
  medplum_organization_ref =
    'legacy:unverified:medplum:' || clinic_id,
  erp_company_ref =
    'legacy:unverified:erp:' || clinic_id,
  bindings_verified_at = NULL,
  binding_provenance = 'LEGACY_UNVERIFIED',
  updated_at = CURRENT_TIMESTAMP
WHERE created_by = 'migration-0038';

INSERT INTO platform_clinic_lifecycle_audit_event (
  id, event_type, actor_id, actor_role, tenant_id, clinic_id,
  from_status, to_status, subject_ref, correlation_id, resource_hash
)
SELECT
  (
    substr(md5('aci-0225:' || tenant_id || ':' || clinic_id), 1, 8) || '-' ||
    substr(md5('aci-0225:' || tenant_id || ':' || clinic_id), 9, 4) || '-' ||
    '4' || substr(md5('aci-0225:' || tenant_id || ':' || clinic_id), 14, 3) || '-' ||
    '8' || substr(md5('aci-0225:' || tenant_id || ':' || clinic_id), 18, 3) || '-' ||
    substr(md5('aci-0225:' || tenant_id || ':' || clinic_id), 21, 12)
  )::uuid,
  'CLINIC_LEGACY_BACKFILLED',
  'migration-0039',
  'PLATFORM_ADMIN',
  tenant_id,
  clinic_id,
  status,
  status,
  'platform-clinic/' || tenant_id || '/' || clinic_id,
  'migration-0039',
  md5('legacy-unverified:' || tenant_id || ':' || clinic_id) ||
    md5('legacy-unverified:scope:' || tenant_id || ':' || clinic_id)
FROM platform_clinic_registry
WHERE created_by = 'migration-0038';
