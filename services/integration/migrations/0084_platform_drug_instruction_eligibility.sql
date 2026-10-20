-- ACI-0478 F07 additive: append-only negative eligibility events (revoke / license invalid / supersede).
-- Preserve 0081-0083 bytes and immutable version rows. No publication permission grants.
-- Data impact: empty event log; optional imported_by for independent-review contract; readers re-check eligibility.
-- Rollback: drop this table/column only; never rewrite historical version or receipt rows.

ALTER TABLE platform_drug_instruction_version
  ADD COLUMN IF NOT EXISTS imported_by text NULL;

CREATE TABLE IF NOT EXISTS platform_drug_instruction_eligibility_event (
  id uuid PRIMARY KEY,
  reference_id text NOT NULL REFERENCES platform_drug_reference(reference_id),
  version_id text NOT NULL REFERENCES platform_drug_instruction_version(version_id),
  event_kind text NOT NULL,
  reason text NOT NULL,
  effective_at timestamptz NOT NULL,
  actor_id text NOT NULL,
  successor_version_id text NULL REFERENCES platform_drug_instruction_version(version_id),
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE platform_drug_instruction_eligibility_event
    ADD CONSTRAINT platform_drug_instruction_eligibility_event_kind_chk
    CHECK (event_kind IN ('REVOKED', 'LICENSE_INVALIDATED', 'SUPERSEDED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS platform_drug_instruction_eligibility_version_effective_idx
  ON platform_drug_instruction_eligibility_event (version_id, effective_at ASC, created_at ASC);

CREATE TRIGGER platform_drug_instruction_eligibility_event_append_only
  BEFORE UPDATE OR DELETE ON platform_drug_instruction_eligibility_event
  FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();
