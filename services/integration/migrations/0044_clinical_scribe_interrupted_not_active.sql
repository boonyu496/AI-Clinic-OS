-- Leftover INTERRUPTED runs after a session has ended were still occupying the
-- one-active-capture unique index, so a new START returned CAPTURE_SESSION_EXISTS
-- while the phone was already standing by. Interrupted is idle, not an open capture.

DROP INDEX IF EXISTS clinical_scribe_one_active_capture_run_per_doctor_idx;

CREATE UNIQUE INDEX clinical_scribe_one_active_capture_run_per_doctor_idx
  ON clinical_scribe_capture_run (tenant_id, clinic_id, doctor_id)
  WHERE state NOT IN (
    'DRAFT_READY',
    'FAILED',
    'CONSENT_WITHDRAWN',
    'INTERRUPTED'
  );

-- Rollback:
-- DROP INDEX IF EXISTS clinical_scribe_one_active_capture_run_per_doctor_idx;
-- CREATE UNIQUE INDEX clinical_scribe_one_active_capture_run_per_doctor_idx
--   ON clinical_scribe_capture_run (tenant_id, clinic_id, doctor_id)
--   WHERE state NOT IN ('DRAFT_READY', 'FAILED', 'CONSENT_WITHDRAWN');
