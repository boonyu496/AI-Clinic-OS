-- ACI-0131 data impact: new empty work-view projection table.
-- Stores only tenant/clinic-scoped task references for the today board.
-- Not a second patient record, ledger, prescription store, or inventory fact.
CREATE TABLE ops_today_task_projection (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  business_date DATE NOT NULL,
  task_kind VARCHAR(32) NOT NULL
    CHECK (
      task_kind IN (
        'WAITING_INTAKE',
        'NOTE_UNSIGNED',
        'RX_UNSIGNED',
        'CHARGE_PENDING',
        'DISPENSE_PENDING',
        'EXCEPTION'
      )
    ),
  exception_code VARCHAR(32)
    CHECK (
      exception_code IS NULL
      OR exception_code IN (
        'PRINT_FAILED',
        'INVENTORY_EXCEPTION',
        'RECONCILIATION_FAILED'
      )
    ),
  source_kind VARCHAR(32) NOT NULL
    CHECK (
      source_kind IN (
        'ENCOUNTER',
        'NOTE',
        'PRESCRIPTION',
        'CHARGE',
        'DISPENSE',
        'STOCK_POSTING',
        'PRINT',
        'INVENTORY'
      )
    ),
  source_id VARCHAR(128) NOT NULL,
  encounter_id VARCHAR(128) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  last_correlation_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ops_today_task_projection_scope_source_unique
    UNIQUE (tenant_id, clinic_id, source_kind, source_id),
  CONSTRAINT ops_today_task_projection_exception_check CHECK (
    (
      task_kind = 'EXCEPTION'
      AND exception_code IS NOT NULL
    )
    OR (
      task_kind <> 'EXCEPTION'
      AND exception_code IS NULL
    )
  ),
  CONSTRAINT ops_today_task_projection_closed_at_check CHECK (
    (status = 'CLOSED' AND closed_at IS NOT NULL)
    OR (status = 'OPEN' AND closed_at IS NULL)
  )
);

CREATE INDEX ops_today_task_projection_scope_date_status_idx
  ON ops_today_task_projection (tenant_id, clinic_id, business_date, status);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE ops_today_task_projection;
