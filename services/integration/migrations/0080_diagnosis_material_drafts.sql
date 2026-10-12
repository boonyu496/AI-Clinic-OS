-- Additive Integration working-layer capture; no clinical approval or platform writes.
CREATE TABLE diagnosis_material_drafts (
  tenant_id text NOT NULL, clinic_id text NOT NULL, id uuid PRIMARY KEY,
  actor_id text NOT NULL, actor_role text NOT NULL CHECK (actor_role IN ('DOCTOR','CLINIC_ADMIN')),
  practitioner_role_reference text,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  source_snapshot jsonb NOT NULL CHECK (jsonb_typeof(source_snapshot)='object'),
  input jsonb NOT NULL CHECK (jsonb_typeof(input)='object'),
  state text NOT NULL DEFAULT 'DRAFT_ONLY' CHECK (state='DRAFT_ONLY'),
  operation_key_hash text NOT NULL CHECK (operation_key_hash ~ '^[a-f0-9]{64}$'),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id,clinic_id,operation_key_hash),
  CHECK ((input->>'kind') IN ('QUALIFICATION','PHYSICIAN_SUITABILITY','SOURCE_USE')),
  CHECK ((input->>'kind') <> 'PHYSICIAN_SUITABILITY' OR
    (actor_role='DOCTOR' AND practitioner_role_reference IS NOT NULL AND practitioner_role_reference ~ '^PractitionerRole/[A-Za-z0-9.-]{1,64}$'))
);
CREATE TABLE diagnosis_material_draft_audit (
  tenant_id text NOT NULL, clinic_id text NOT NULL, id uuid PRIMARY KEY,
  actor_id text NOT NULL, actor_role text NOT NULL,
  action text NOT NULL CHECK (action IN ('SUBMITTED','READ','REPLAYED')),
  draft_id uuid, correlation_id text NOT NULL, fingerprint text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION guard_diagnosis_material_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'DIAGNOSIS_MATERIAL_APPEND_ONLY'; END $$;
CREATE TRIGGER diagnosis_material_drafts_append_only BEFORE UPDATE OR DELETE ON diagnosis_material_drafts
FOR EACH ROW EXECUTE FUNCTION guard_diagnosis_material_append_only();
CREATE TRIGGER diagnosis_material_draft_audit_append_only BEFORE UPDATE OR DELETE ON diagnosis_material_draft_audit
FOR EACH ROW EXECUTE FUNCTION guard_diagnosis_material_append_only();
