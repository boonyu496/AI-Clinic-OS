import { beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresInventoryReminderAuditRepository } from "./inventory-reminder-audit-repository.js";

const query = vi.fn().mockResolvedValue({ rows: [] });
const repository = new PostgresInventoryReminderAuditRepository({ query });

describe("PostgresInventoryReminderAuditRepository", () => {
  beforeEach(() => query.mockClear());

  it("appends identifier-only read audit without quantities or item names", async () => {
    await repository.append({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "correlation-1",
      action: "INVENTORY_REMINDER_READ",
      outcome: "SUCCEEDED",
      asOfDate: "2026-09-12",
      operationId: "inventory-reminders:INVENTORY_REMINDER_READ:correlation-1",
    });

    expect(query).toHaveBeenCalledOnce();
    const [sql, parameters] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("ops_inventory_reminder_audit_event");
    expect(parameters).toEqual(
      expect.arrayContaining([
        "tenant-a",
        "clinic-a",
        "INVENTORY_REMINDER_READ:SUCCEEDED",
        "doctor-1",
        "DOCTOR",
        "correlation-1",
        "2026-09-12",
        "inventory-reminders:INVENTORY_REMINDER_READ:correlation-1",
      ]),
    );
    expect(JSON.stringify(parameters)).not.toMatch(
      /quantity|阿莫西林|availableBaseQuantity/,
    );
  });
});
