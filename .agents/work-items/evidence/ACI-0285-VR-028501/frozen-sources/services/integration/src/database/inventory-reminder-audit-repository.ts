import { createHash, randomUUID } from "node:crypto";
import type {
  InventoryReminderAuditInput,
  InventoryReminderAuditRepository,
} from "../ports/inventory-reminder-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function inventoryReminderAuditHash(
  input: InventoryReminderAuditInput,
): string {
  return createHash("sha256")
    .update(
      [
        input.action,
        input.outcome,
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.actorRole,
        input.correlationId,
        input.asOfDate ?? "",
        input.operationId ?? "",
        input.failureCode ?? "",
      ].join(":"),
    )
    .digest("hex");
}

export class PostgresInventoryReminderAuditRepository implements InventoryReminderAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(input: InventoryReminderAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO ops_inventory_reminder_audit_event (
         id, tenant_id, clinic_id, event_type, actor_id, actor_role,
         correlation_id, resource_hash, business_date, operation_id, failure_code
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        `${input.action}:${input.outcome}`,
        input.actorId,
        input.actorRole,
        input.correlationId,
        inventoryReminderAuditHash(input),
        input.asOfDate ?? null,
        input.operationId ?? null,
        input.failureCode ?? null,
      ],
    );
  }
}
