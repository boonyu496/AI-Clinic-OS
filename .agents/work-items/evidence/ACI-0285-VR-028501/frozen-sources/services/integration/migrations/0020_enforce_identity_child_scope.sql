-- ACI-0143 correction: make role and qualification scope match membership.
-- Data impact: no rows are rewritten. Migration validation fails closed if an
-- existing child row has a tenant_id/clinic_id different from its membership.
-- Rollback: drop the two *_membership_scope_fkey constraints, restore each
-- membership_id-only foreign key, then drop identity_clinic_membership_id_scope_key.

ALTER TABLE identity_clinic_membership
  ADD CONSTRAINT identity_clinic_membership_id_scope_key
  UNIQUE (id, tenant_id, clinic_id);

ALTER TABLE identity_role_assignment
  DROP CONSTRAINT identity_role_assignment_membership_id_fkey,
  ADD CONSTRAINT identity_role_assignment_membership_scope_fkey
    FOREIGN KEY (membership_id, tenant_id, clinic_id)
    REFERENCES identity_clinic_membership (id, tenant_id, clinic_id);

ALTER TABLE identity_qualification_projection
  DROP CONSTRAINT identity_qualification_projection_membership_id_fkey,
  ADD CONSTRAINT identity_qualification_projection_membership_scope_fkey
    FOREIGN KEY (membership_id, tenant_id, clinic_id)
    REFERENCES identity_clinic_membership (id, tenant_id, clinic_id);
