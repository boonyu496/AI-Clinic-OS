-- ACI-0293 data impact: tenant/clinic-scoped clinic operational billing expenses.
-- Historical rows: none; table starts empty.
-- Operational facts: category, amount, payee, payment method, void state.
CREATE TABLE IF NOT EXISTS billing_expense (
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  expense_id VARCHAR(64) NOT NULL,
  expense_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, clinic_id, expense_id)
);

CREATE INDEX IF NOT EXISTS billing_expense_scope_updated_idx
  ON billing_expense (tenant_id, clinic_id, updated_at DESC);

-- Rollback:
-- DROP TABLE IF EXISTS billing_expense;
