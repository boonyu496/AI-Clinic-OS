-- Empty-lab rollback only. Non-empty history is preserved; disable route wiring instead.
BEGIN;
LOCK TABLE diagnosis_material_drafts, diagnosis_material_draft_audit IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM diagnosis_material_drafts) OR EXISTS (SELECT 1 FROM diagnosis_material_draft_audit)
  THEN RAISE EXCEPTION 'DIAGNOSIS_MATERIAL_HISTORY_REQUIRES_PRESERVATION'; END IF;
END $$;
DROP TABLE diagnosis_material_draft_audit;
DROP TABLE diagnosis_material_drafts;
DROP FUNCTION guard_diagnosis_material_append_only();
COMMIT;
