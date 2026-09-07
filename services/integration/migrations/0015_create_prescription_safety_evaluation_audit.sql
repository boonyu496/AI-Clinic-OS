-- ACI-0122 data impact: append-only audit of prescription safety evaluations.
-- Stores identifiers, rule-pack version/hash and outcome hashes only.
-- Does not store doses, allergy names, clinical notes, transcripts or tokens.
CREATE TABLE prescription_safety_evaluation_audit (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128),
  correlation_id VARCHAR(128) NOT NULL,
  rule_pack_id VARCHAR(128) NOT NULL,
  rule_pack_version VARCHAR(64) NOT NULL,
  rule_pack_content_hash CHAR(64) NOT NULL,
  overall_outcome VARCHAR(32) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  result_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX prescription_safety_evaluation_audit_scope_idx
  ON prescription_safety_evaluation_audit (
    tenant_id,
    clinic_id,
    patient_id,
    created_at DESC
  );

-- Rollback before shared-environment acceptance only:
-- DROP TABLE prescription_safety_evaluation_audit;
