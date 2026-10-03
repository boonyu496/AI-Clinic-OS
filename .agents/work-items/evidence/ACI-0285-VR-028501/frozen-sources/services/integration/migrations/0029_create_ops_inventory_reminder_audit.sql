-- ACI-0184 data impact: new empty tenant/clinic-scoped append-only
-- inventory-reminder read audit table. Stores only identifiers, action,
-- outcome and a reference hash. No quantities, item names, batches or
-- patient data. Historical rows: none; table starts empty.
CREATE TABLE ops_inventory_reminder_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  business_date DATE,
  operation_id VARCHAR(128),
  failure_code VARCHAR(96),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ops_inventory_reminder_audit_scope_created_idx
  ON ops_inventory_reminder_audit_event (tenant_id, clinic_id, created_at DESC);

-- Rollback before shared-environment acceptance only:
-- DROP TABLE ops_inventory_reminder_audit_event;
