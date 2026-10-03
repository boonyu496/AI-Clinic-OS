export type InventoryReminderAuditAction = "INVENTORY_REMINDER_READ";

export type InventoryReminderAuditOutcome =
  "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface InventoryReminderAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: InventoryReminderAuditAction;
  outcome: InventoryReminderAuditOutcome;
  asOfDate?: string;
  operationId?: string;
  failureCode?: string;
}

export interface InventoryReminderAuditRepository {
  append(input: InventoryReminderAuditInput): Promise<void>;
}
