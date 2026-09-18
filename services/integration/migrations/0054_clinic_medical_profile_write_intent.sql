-- WP-4.1 repair: durable clinic-scope write intent / pending gate.
-- One unresolved write per (tenant_id, clinic_id). Pre-registered and
-- committed before the profile+audit transaction so a lost COMMIT or a
-- failed unknown-receipt insert cannot be mistaken for "no write".
-- Status is only IN_PROGRESS or OUTCOME_UNKNOWN. SUCCEEDED lives on the
-- original-key receipt table; this row is deleted only after a confirmed
-- COMMIT of that success. Ordinary GET, a matching current profile, or an
-- administrator click MUST NOT delete this row.
-- Reconciliation (ops, not an HTTP unlock): inspect
-- clinic_medical_profile_audit_event for the intent correlation_id.
-- If the audit row exists, the write committed — insert/keep SUCCEEDED
-- receipt then DELETE this intent. If audit is absent and the profile
-- version/correlation did not change, the write rolled back — DELETE
-- this intent. If evidence is incomplete, keep the gate.
-- Rollback before shared-environment acceptance:
--   DROP TABLE IF EXISTS clinic_medical_profile_write_intent;
-- 0052/0053 have not been applied to a shared environment.

CREATE TABLE clinic_medical_profile_write_intent (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('IN_PROGRESS', 'OUTCOME_UNKNOWN')),
  medicine_type VARCHAR(32) NOT NULL
    CHECK (medicine_type IN ('WESTERN', 'TCM', 'INTEGRATED')),
  expected_version INTEGER NOT NULL CHECK (expected_version >= 0),
  correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id)
);
