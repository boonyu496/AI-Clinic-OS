-- ACI-0242: allow revoked-failure audit events for knowledge withdrawal.
-- Additive. Do not rewrite 0057.
-- Rollback before shared-environment acceptance:
-- restore the 0057 knowledge_ingestion_audit_event_check values.

ALTER TABLE knowledge_ingestion_audit
  DROP CONSTRAINT knowledge_ingestion_audit_event_check;

ALTER TABLE knowledge_ingestion_audit
  ADD CONSTRAINT knowledge_ingestion_audit_event_check
  CHECK (event_type IN (
    'KNOWLEDGE_RELEASE_IMPORTED',
    'KNOWLEDGE_RELEASE_STAGED',
    'KNOWLEDGE_RELEASE_ACTIVATED',
    'KNOWLEDGE_RELEASE_SUPERSEDED',
    'KNOWLEDGE_RELEASE_REVOKED',
    'KNOWLEDGE_RELEASE_REVOKE_FAILED',
    'KNOWLEDGE_RELEASE_REVIEWED',
    'KNOWLEDGE_RELEASE_APPROVED',
    'KNOWLEDGE_RELEASE_REJECTED',
    'KNOWLEDGE_RELEASE_IMPORT_FAILED',
    'KNOWLEDGE_RELEASE_ACTIVATE_FAILED',
    'KNOWLEDGE_RELEASE_REVIEW_FAILED',
    'KNOWLEDGE_CLINIC_FORMULA_AUTHORED',
    'KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED',
    'KNOWLEDGE_CLINIC_FORMULA_RECONCILED'
  ));
