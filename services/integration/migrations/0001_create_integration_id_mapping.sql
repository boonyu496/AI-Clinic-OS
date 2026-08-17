CREATE TABLE integration_id_mapping (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL,
  clinic_id VARCHAR(64) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  source_system VARCHAR(32) NOT NULL,
  source_id VARCHAR(255) NOT NULL,
  target_system VARCHAR(32) NOT NULL,
  target_id VARCHAR(255) NOT NULL,
  sync_status VARCHAR(32) NOT NULL DEFAULT 'PENDING'
    CHECK (sync_status IN (
      'PENDING',
      'PROCESSING',
      'SUCCEEDED',
      'RETRY_SCHEDULED',
      'DEAD_LETTER',
      'MANUAL_REVIEW'
    )),
  source_version VARCHAR(128),
  target_version VARCHAR(128),
  last_correlation_id VARCHAR(128) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT integration_id_mapping_source_unique UNIQUE (
    tenant_id,
    clinic_id,
    resource_type,
    source_system,
    source_id,
    target_system
  ),
  CONSTRAINT integration_id_mapping_target_unique UNIQUE (
    tenant_id,
    clinic_id,
    resource_type,
    target_system,
    target_id,
    source_system
  )
);

CREATE INDEX integration_id_mapping_target_lookup_idx
  ON integration_id_mapping (
    tenant_id,
    clinic_id,
    resource_type,
    target_system,
    target_id
  );

CREATE INDEX integration_id_mapping_sync_status_idx
  ON integration_id_mapping (sync_status, updated_at);
