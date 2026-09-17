-- WP-2.3 R1: persist APPROVE vs REJECT as distinct append-only events.
-- Additive. Do not rewrite 0048/0049. Historical KNOWLEDGE_RELEASE_REVIEWED
-- rows remain valid; new review writes use APPROVED or REJECTED.
-- Rollback before shared-environment acceptance:
-- restore the 0049 knowledge_ingestion_audit_event_check values.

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
    'KNOWLEDGE_RELEASE_REVIEW_FAILED'
  ));
