-- Platform-global NHC ICD-10 clinical edition catalog with versioned releases.
-- Knowledge/reference layer only; Medplum Condition remains the clinical SoT.
-- Do not copy the copyrighted xlsx into git. Historical rows: none; tables start empty.
CREATE TABLE diagnosis_code_system_release (
  id UUID PRIMARY KEY,
  publisher VARCHAR(256) NOT NULL,
  title VARCHAR(256) NOT NULL,
  version_label VARCHAR(64) NOT NULL,
  coding_system VARCHAR(256) NOT NULL,
  coding_version VARCHAR(64) NOT NULL,
  source_filename VARCHAR(256) NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count > 0),
  status VARCHAR(16) NOT NULL,
  license_kind VARCHAR(64) NOT NULL,
  imported_by VARCHAR(128) NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_by VARCHAR(128),
  activated_at TIMESTAMPTZ,
  CONSTRAINT diagnosis_code_system_release_status_check
    CHECK (status IN ('STAGED', 'ACTIVE', 'SUPERSEDED', 'REVOKED')),
  CONSTRAINT diagnosis_code_system_release_license_check
    CHECK (license_kind = 'NOT_LICENSED_FOR_REDISTRIBUTION'),
  CONSTRAINT diagnosis_code_system_release_sha_unique UNIQUE (content_sha256)
);

CREATE UNIQUE INDEX diagnosis_code_system_one_active_idx
  ON diagnosis_code_system_release (status)
  WHERE status = 'ACTIVE';

CREATE TABLE diagnosis_code_item (
  release_id UUID NOT NULL REFERENCES diagnosis_code_system_release (id),
  code VARCHAR(64) NOT NULL,
  display VARCHAR(512) NOT NULL,
  PRIMARY KEY (release_id, code)
);

CREATE INDEX diagnosis_code_item_display_idx
  ON diagnosis_code_item (release_id, display);

CREATE TABLE diagnosis_code_system_release_audit (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  release_id UUID NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  content_sha256 CHAR(64),
  row_count INTEGER,
  failure_code VARCHAR(64),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT diagnosis_code_system_release_audit_event_check
    CHECK (event_type IN (
      'DIAGNOSIS_CODE_RELEASE_IMPORTED',
      'DIAGNOSIS_CODE_RELEASE_ACTIVATED',
      'DIAGNOSIS_CODE_RELEASE_SUPERSEDED',
      'DIAGNOSIS_CODE_RELEASE_REVOKED',
      'DIAGNOSIS_CODE_RELEASE_IMPORT_FAILED',
      'DIAGNOSIS_CODE_RELEASE_ACTIVATE_FAILED'
    ))
);

CREATE INDEX diagnosis_code_system_release_audit_recorded_idx
  ON diagnosis_code_system_release_audit (recorded_at, event_type);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE diagnosis_code_system_release_audit;
-- DROP TABLE diagnosis_code_item;
-- DROP TABLE diagnosis_code_system_release;
