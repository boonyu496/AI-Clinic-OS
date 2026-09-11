import { createHash, randomUUID } from "node:crypto";
import type {
  TodayTaskBoardAuditInput,
  TodayTaskBoardAuditRepository,
} from "../ports/today-task-board-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function todayBoardAuditHash(input: TodayTaskBoardAuditInput): string {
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
        input.businessDate ?? "",
        input.operationId ?? "",
        input.failureCode ?? "",
      ].join(":"),
    )
    .digest("hex");
}

export class PostgresTodayTaskBoardAuditRepository implements TodayTaskBoardAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(input: TodayTaskBoardAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO ops_today_task_board_audit_event (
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
        todayBoardAuditHash(input),
        input.businessDate ?? null,
        input.operationId ?? null,
        input.failureCode ?? null,
      ],
    );
  }
}
