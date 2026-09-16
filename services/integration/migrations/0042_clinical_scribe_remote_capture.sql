-- ACI-0226: remotely coordinated Android Edge H5 capture.
-- Clinical facts remain in Medplum; these tables contain only capture working
-- state and encrypted short-lived audio chunks. No patient narrative is stored
-- in the device or command tables.

ALTER TABLE clinical_scribe_audit_event
  ALTER COLUMN session_id DROP NOT NULL;

CREATE TABLE clinical_scribe_capture_device (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  doctor_id VARCHAR(256) NOT NULL,
  state VARCHAR(16) NOT NULL CHECK (state IN ('READY', 'BUSY', 'REVOKED')),
  last_heartbeat_at TIMESTAMPTZ NOT NULL,
  lease_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX clinical_scribe_one_capture_device_per_doctor_idx
  ON clinical_scribe_capture_device (tenant_id, clinic_id, doctor_id)
  WHERE state <> 'REVOKED';

CREATE INDEX clinical_scribe_capture_device_lease_idx
  ON clinical_scribe_capture_device (tenant_id, clinic_id, lease_expires_at)
  WHERE state <> 'REVOKED';

CREATE TABLE clinical_scribe_capture_run (
  session_id UUID PRIMARY KEY REFERENCES clinical_scribe_session(id),
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  doctor_id VARCHAR(256) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  device_id UUID NOT NULL REFERENCES clinical_scribe_capture_device(id),
  state VARCHAR(32) NOT NULL CHECK (state IN (
    'STARTING', 'RECORDING', 'PAUSED', 'UPLOADING', 'TRANSCRIBING',
    'DRAFTING', 'DRAFT_READY', 'INTERRUPTED', 'FAILED',
    'CONSENT_WITHDRAWN'
  )),
  command_action VARCHAR(24) CHECK (command_action IN (
    'START', 'PAUSE', 'RESUME', 'STOP', 'WITHDRAW_CONSENT'
  )),
  command_version INTEGER NOT NULL DEFAULT 0 CHECK (command_version >= 0),
  acknowledged_command_version INTEGER NOT NULL DEFAULT 0
    CHECK (acknowledged_command_version >= 0),
  command_idempotency_key_hash CHAR(64),
  command_issued_at TIMESTAMPTZ NOT NULL,
  active_recording_ms INTEGER NOT NULL DEFAULT 0
    CHECK (active_recording_ms BETWEEN 0 AND 1800000),
  last_heartbeat_at TIMESTAMPTZ NOT NULL,
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, clinic_id, doctor_id, session_id),
  UNIQUE (tenant_id, clinic_id, encounter_id, session_id)
);

CREATE UNIQUE INDEX clinical_scribe_one_active_capture_run_per_doctor_idx
  ON clinical_scribe_capture_run (tenant_id, clinic_id, doctor_id)
  WHERE state NOT IN ('DRAFT_READY', 'FAILED', 'CONSENT_WITHDRAWN');

CREATE INDEX clinical_scribe_capture_run_device_idx
  ON clinical_scribe_capture_run (tenant_id, clinic_id, device_id, updated_at DESC);

CREATE TABLE clinical_scribe_audio_chunk (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  doctor_id VARCHAR(256) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  session_id UUID NOT NULL REFERENCES clinical_scribe_session(id),
  device_id UUID NOT NULL REFERENCES clinical_scribe_capture_device(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND 1048576),
  content_sha256 CHAR(64) NOT NULL,
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  encryption_context_version SMALLINT NOT NULL DEFAULT 1
    CHECK (encryption_context_version = 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, clinic_id, doctor_id, session_id, sequence)
);

CREATE INDEX clinical_scribe_audio_chunk_session_idx
  ON clinical_scribe_audio_chunk (
    tenant_id, clinic_id, doctor_id, encounter_id, session_id, sequence
  );

-- Rollback is application-first: stop new capture traffic, reconcile active
-- runs and encrypted chunks, then (only before shared acceptance) drop in
-- dependency order. Append-only clinical_scribe_audit_event rows are retained.
-- DROP TABLE clinical_scribe_audio_chunk;
-- DROP TABLE clinical_scribe_capture_run;
-- DROP TABLE clinical_scribe_capture_device;
