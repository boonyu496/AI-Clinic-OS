-- ACI-0319/W07: Optional reviewed staff display projection; no authority or
-- Practitioner facts are inferred. Existing rows remain null unless an
-- authorized identity process has already established a name.
-- Compatibility: some environments have the historical ACI-0304 display_name
-- column. Preserve that column and its values; do not rewrite old migrations.
ALTER TABLE identity_user
  ADD COLUMN IF NOT EXISTS display_name VARCHAR(128);

-- Rollback: roll back the application mapper first and retain this nullable
-- column and its reviewed values. Dropping a pre-existing column is unsafe;
-- no destructive SQL rollback is supplied.
