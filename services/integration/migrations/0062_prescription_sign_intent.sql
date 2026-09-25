-- ACI-0278: Freeze the formal prescription sign request before the first Medplum write.
-- Existing rows remain NULL and unchanged. New attempts store only hashes/actor, not Rx text.
ALTER TABLE prescription_draft
  ADD COLUMN sign_intent_key_hash CHAR(64),
  ADD COLUMN sign_intent_payload_hash CHAR(64),
  ADD COLUMN sign_intent_actor_id VARCHAR(256),
  ADD COLUMN sign_intent_started_at TIMESTAMPTZ;

ALTER TABLE prescription_draft
  ADD CONSTRAINT prescription_sign_intent_complete_check CHECK (
    (sign_intent_key_hash IS NULL AND sign_intent_payload_hash IS NULL
      AND sign_intent_actor_id IS NULL AND sign_intent_started_at IS NULL)
    OR
    (sign_intent_key_hash IS NOT NULL AND sign_intent_payload_hash IS NOT NULL
      AND sign_intent_actor_id IS NOT NULL AND sign_intent_started_at IS NOT NULL)
  );

-- Rollback only after stopping sign traffic and reconciling every pending formal
-- MedicationRequest; otherwise removing this fence would permit changed-key retries.
-- ALTER TABLE prescription_draft DROP CONSTRAINT prescription_sign_intent_complete_check;
-- ALTER TABLE prescription_draft DROP COLUMN sign_intent_key_hash,
--   DROP COLUMN sign_intent_payload_hash, DROP COLUMN sign_intent_actor_id,
--   DROP COLUMN sign_intent_started_at;
