-- Allow ai_run.provider to record the assigned LLM vendor.
-- Data impact: existing rows remain 'deepseek'. No FHIR/clinical change.
-- Rollback: restore CHECK (provider = 'deepseek') only if no openai_compatible rows exist.

ALTER TABLE ai_run DROP CONSTRAINT IF EXISTS ai_run_provider_check;
ALTER TABLE ai_run ADD CONSTRAINT ai_run_provider_check
  CHECK (provider IN ('deepseek', 'openai_compatible'));
