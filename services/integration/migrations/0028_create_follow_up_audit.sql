-- ACI-0182 data impact: follow-up facts remain exclusively in Medplum/FHIR
-- Task resources. This append-only table stores only minimum scoped identifiers,
-- outcomes and a resource hash; no patient demographics or clinical text.
CREATE TABLE follow_up_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('ATTEMPTED', 'SUCCEEDED', 'FAILED')),
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128),
  encounter_id VARCHAR(128),
  follow_up_id VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX follow_up_audit_scope_time_idx
  ON follow_up_audit_event (tenant_id, clinic_id, created_at DESC);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE follow_up_audit_event;
