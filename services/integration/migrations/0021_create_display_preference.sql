-- ACI-0110 data impact: new empty staff UI preference tables.
-- Stores tenant/clinic/principal scoped font scale only.
-- Not a patient record, clinical note, prescription, or financial ledger.
CREATE TABLE display_preference (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  principal_id VARCHAR(256) NOT NULL,
  font_scale VARCHAR(32) NOT NULL
    CHECK (font_scale IN ('standard', 'large', 'extra-large')),
  version INTEGER NOT NULL CHECK (version > 0),
  last_idempotency_key VARCHAR(128) NOT NULL,
  last_correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT display_preference_scope_principal_unique
    UNIQUE (tenant_id, clinic_id, principal_id)
);

CREATE INDEX display_preference_scope_principal_idx
  ON display_preference (tenant_id, clinic_id, principal_id);

CREATE TABLE display_preference_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  principal_id VARCHAR(256) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  font_scale VARCHAR(32) NOT NULL
    CHECK (font_scale IN ('standard', 'large', 'extra-large')),
  version INTEGER NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX display_preference_audit_scope_actor_idx
  ON display_preference_audit_event (
    tenant_id,
    clinic_id,
    principal_id,
    created_at DESC
  );

-- Rollback before shared-environment acceptance only:
-- DROP TABLE display_preference_audit_event;
-- DROP TABLE display_preference;
