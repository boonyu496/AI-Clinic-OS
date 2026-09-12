import type {
  InventoryReminderAuditInput,
  InventoryReminderAuditRepository,
} from "../../ports/inventory-reminder-audit-repository.js";

export class InMemoryInventoryReminderAuditRepository implements InventoryReminderAuditRepository {
  readonly records: InventoryReminderAuditInput[] = [];

  async append(input: InventoryReminderAuditInput): Promise<void> {
    this.records.push(input);
  }
}

export class FailingInventoryReminderAuditRepository implements InventoryReminderAuditRepository {
  async append(): Promise<void> {
    throw new Error("inventory reminder audit unavailable");
  }
}
