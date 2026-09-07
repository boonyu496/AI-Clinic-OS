-- ACI-0123 data impact: new empty working-layer prescription draft table.
-- One current draft per tenant/clinic/encounter. Not a second formal Rx store.
-- Formal MedicationRequest is written to Medplum only after explicit doctor sign.
CREATE TABLE prescription_draft (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  status VARCHAR(32) NOT NULL
    CHECK (status IN ('DRAFT', 'DRAFT_AI_GENERATED', 'SIGNED', 'DECLINED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  author_id VARCHAR(256) NOT NULL,
  lines_json JSONB NOT NULL,
  content_hash CHAR(64) NOT NULL,
  source_type VARCHAR(32) NOT NULL CHECK (source_type IN ('manual', 'AI_GENERATED')),
  original_ai_snapshot_hash CHAR(64),
  safety_overall_outcome VARCHAR(32)
    CHECK (
      safety_overall_outcome IS NULL
      OR safety_overall_outcome IN ('PASS', 'BLOCKED', 'ABSTAINED')
    ),
  safety_content_hash CHAR(64),
  safety_result_hash CHAR(64),
  safety_rule_pack_id VARCHAR(128),
  safety_rule_pack_version VARCHAR(64),
  safety_rule_pack_content_hash CHAR(64),
  safety_evaluated_at TIMESTAMPTZ,
  signed_at TIMESTAMPTZ,
  signed_by VARCHAR(256),
  medication_request_ids JSONB,
  decline_reason_code VARCHAR(48),
  decline_reason_detail TEXT,
  sign_acknowledgment_code VARCHAR(64),
  sign_acknowledgment_text TEXT,
  idempotency_key_hash CHAR(64) NOT NULL,
  last_correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT prescription_draft_scope_encounter_unique
    UNIQUE (tenant_id, clinic_id, encounter_id),
  CONSTRAINT prescription_draft_scope_idempotency_unique
    UNIQUE (tenant_id, clinic_id, idempotency_key_hash)
);

CREATE INDEX prescription_draft_scope_patient_idx
  ON prescription_draft (tenant_id, clinic_id, patient_id);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE prescription_draft;
