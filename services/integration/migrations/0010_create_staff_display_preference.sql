-- ACI-0110: tenant- and clinic-scoped staff display preferences.
-- The identity membership composite foreign key prevents a preference row from
-- being attached to a staff identity outside its clinic scope.
-- Rollback: DROP TABLE staff_display_preference_operation;
--           DROP TABLE staff_display_preference;

CREATE TABLE staff_display_preference (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  user_id UUID NOT NULL,
  font_size VARCHAR(32) NOT NULL
    CHECK (font_size IN ('STANDARD', 'LARGE', 'EXTRA_LARGE')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, user_id),
  FOREIGN KEY (user_id, tenant_id, clinic_id)
    REFERENCES identity_clinic_membership (user_id, tenant_id, clinic_id)
);

CREATE TABLE staff_display_preference_operation (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  user_id UUID NOT NULL,
  idempotency_key_hash CHAR(64) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  result_font_size VARCHAR(32) NOT NULL
    CHECK (result_font_size IN ('STANDARD', 'LARGE', 'EXTRA_LARGE')),
  result_version INTEGER NOT NULL CHECK (result_version > 0),
  result_updated_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, user_id, idempotency_key_hash),
  FOREIGN KEY (user_id, tenant_id, clinic_id)
    REFERENCES identity_clinic_membership (user_id, tenant_id, clinic_id)
);
