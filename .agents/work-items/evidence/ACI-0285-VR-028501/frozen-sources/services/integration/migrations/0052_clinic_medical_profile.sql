-- WP-4.1 clinic medical type software slice.
-- Integration owns medicine-type configuration only. Patient/Condition facts
-- remain Medplum; inventory/finance remain ERPNext; knowledge is not a second
-- chart. Derived rx_modes / knowledge_domains / safety packs / diagnosis
-- systems are computed from medicine_type in domain code, not stored as
-- client-supplied JSON, so an administrator cannot invent rule packs.
-- clinic.p0.cross-check is not authorized and must not be persisted.
-- clinic.p0.tcm-core remains unsigned and must not be production-pinned.
-- PK is (tenant_id, clinic_id) to satisfy tenant isolation; the Phase 1
-- deferred draft that used clinic_id UUID PK is not used.
-- Rollback before shared-environment acceptance only:
--   DROP TABLE IF EXISTS clinic_medical_profile_audit_event;
--   DROP TABLE IF EXISTS clinic_medical_profile;
-- 0052 has not been applied to a shared environment.

CREATE TABLE clinic_medical_profile (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  medicine_type VARCHAR(32) NOT NULL
    CHECK (medicine_type IN ('WESTERN', 'TCM', 'INTEGRATED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  last_idempotency_key VARCHAR(128) NOT NULL,
  last_correlation_id VARCHAR(128) NOT NULL,
  updated_by VARCHAR(256) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id),
  CONSTRAINT clinic_medical_profile_registry_fk
    FOREIGN KEY (tenant_id, clinic_id)
    REFERENCES platform_clinic_registry (tenant_id, clinic_id)
);

CREATE TABLE clinic_medical_profile_audit_event (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL
    CHECK (event_type = 'CLINIC_MEDICAL_PROFILE_UPDATED'),
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(32) NOT NULL CHECK (actor_role = 'PLATFORM_ADMIN'),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  medicine_type VARCHAR(32) NOT NULL
    CHECK (medicine_type IN ('WESTERN', 'TCM', 'INTEGRATED')),
  version INTEGER NOT NULL CHECK (version > 0),
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX clinic_medical_profile_audit_scope_idx
  ON clinic_medical_profile_audit_event (tenant_id, clinic_id, created_at DESC);
