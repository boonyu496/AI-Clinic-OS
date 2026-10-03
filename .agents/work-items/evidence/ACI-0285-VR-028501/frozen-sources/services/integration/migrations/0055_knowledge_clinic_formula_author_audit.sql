-- WP-4.2 ACI-0235: clinic-authored formula write events.
-- Additive. Do not rewrite 0048/0049/0050.
-- Rollback before shared-environment acceptance:
-- restore the 0050 knowledge_ingestion_audit_event_check values.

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
    'KNOWLEDGE_RELEASE_REVIEWED',
    'KNOWLEDGE_RELEASE_APPROVED',
    'KNOWLEDGE_RELEASE_REJECTED',
    'KNOWLEDGE_RELEASE_IMPORT_FAILED',
    'KNOWLEDGE_RELEASE_ACTIVATE_FAILED',
    'KNOWLEDGE_RELEASE_REVIEW_FAILED',
    'KNOWLEDGE_CLINIC_FORMULA_AUTHORED',
    'KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED'
  ));
