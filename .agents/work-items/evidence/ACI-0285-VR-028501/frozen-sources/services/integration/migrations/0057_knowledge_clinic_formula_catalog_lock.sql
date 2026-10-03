-- WP-4.2 ACI-0235 second repair: clinic-scoped catalog lock for formula
-- authoring and herb review/publish, plus audited unknown-write reconcile.
-- Additive. Do not rewrite 0048/0055/0056.
-- Rollback before shared-environment acceptance:
--   DROP TABLE IF EXISTS knowledge_clinic_catalog_lock;
--   restore 0056 receipt status CHECK and 0055 audit event CHECK.

CREATE TABLE knowledge_clinic_catalog_lock (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  PRIMARY KEY (tenant_id, clinic_id)
);

ALTER TABLE knowledge_clinic_formula_operation_receipt
  DROP CONSTRAINT knowledge_clinic_formula_operation_receipt_status_check;

ALTER TABLE knowledge_clinic_formula_operation_receipt
  ADD CONSTRAINT knowledge_clinic_formula_operation_receipt_status_check
  CHECK (status IN ('SUCCEEDED', 'OUTCOME_UNKNOWN', 'CONFIRMED_ABSENT'));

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
    'KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED',
    'KNOWLEDGE_CLINIC_FORMULA_RECONCILED'
  ));
