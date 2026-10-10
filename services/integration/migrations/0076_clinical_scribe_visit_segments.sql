-- ACI-0360: existing devices require a fresh foreground microphone heartbeat.
-- Existing note provenance is empty; no clinical content or signed record is rewritten.
ALTER TABLE clinical_scribe_capture_device ADD COLUMN microphone_ready BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE encounter_note_draft ADD COLUMN scribe_sources JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scribe_sources) = 'array');
-- Rollback: stop capture first, revert both apps/services, then DROP COLUMN microphone_ready.
-- Preserve scribe_sources and audits on rollback so adoption history is not lost.
