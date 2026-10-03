import { randomUUID } from "node:crypto";
import type {
  TodayTaskExceptionCode,
  TodayTaskKind,
  TodayTaskRef,
  TodayTaskSourceKind,
  TodayTaskStatus,
} from "../domain/today-task-board.js";
import { projectTodayTask } from "../domain/today-task-board.js";
import type { RequestContext } from "../domain/patient.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";

export interface SqlExecutor {
  query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface TodayTaskProjectionRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  business_date: Date | string;
  task_kind: TodayTaskKind;
  exception_code: TodayTaskExceptionCode | null;
  source_kind: TodayTaskSourceKind;
  source_id: string;
  encounter_id: string;
  patient_id: string;
  status: TodayTaskStatus;
  opened_at: Date;
  closed_at: Date | null;
}

const RETURNING_COLUMNS = `
  id,
  tenant_id,
  clinic_id,
  business_date,
  task_kind,
  exception_code,
  source_kind,
  source_id,
  encounter_id,
  patient_id,
  status,
  opened_at,
  closed_at`;

function dateOnly(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function toRef(row: TodayTaskProjectionRow): TodayTaskRef {
  return projectTodayTask({
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    businessDate: dateOnly(row.business_date),
    kind: row.task_kind,
    ...(row.exception_code ? { exceptionCode: row.exception_code } : {}),
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: row.status,
    openedAt: row.opened_at.toISOString(),
    ...(row.closed_at ? { closedAt: row.closed_at.toISOString() } : {}),
  });
}

export class PostgresTodayTaskProjectionRepository implements TodayTaskProjectionRepository {
  constructor(private readonly database: SqlExecutor) {}

  async listOpen(
    context: RequestContext,
    businessDate: string,
  ): Promise<TodayTaskRef[]> {
    const result = await this.database.query<TodayTaskProjectionRow>(
      `SELECT ${RETURNING_COLUMNS}
       FROM ops_today_task_projection
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND status = 'OPEN'
         AND (
           (
             task_kind IN (
               'WAITING_INTAKE',
               'NOTE_UNSIGNED',
               'RX_UNSIGNED',
               'CHARGE_PENDING',
               'DISPENSE_PENDING'
             )
             AND business_date <= $3::date
           )
           OR (
             task_kind IN ('FOLLOW_UP', 'EXCEPTION')
             AND business_date = $3::date
           )
         )`,
      [context.tenantId, context.clinicId, businessDate],
    );
    return result.rows.map(toRef);
  }

  async upsert(task: TodayTaskRef): Promise<TodayTaskRef> {
    const bound = projectTodayTask(task);
    const result = await this.database.query<TodayTaskProjectionRow>(
      `INSERT INTO ops_today_task_projection (
         id, tenant_id, clinic_id, business_date, task_kind, exception_code,
         source_kind, source_id, encounter_id, patient_id, status, opened_at,
         closed_at, last_correlation_id
       ) VALUES (
         $1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
       )
       ON CONFLICT (tenant_id, clinic_id, source_kind, source_id)
       DO UPDATE SET
         id = EXCLUDED.id,
         business_date = EXCLUDED.business_date,
         task_kind = EXCLUDED.task_kind,
         exception_code = EXCLUDED.exception_code,
         encounter_id = EXCLUDED.encounter_id,
         patient_id = EXCLUDED.patient_id,
         status = EXCLUDED.status,
         opened_at = EXCLUDED.opened_at,
         closed_at = EXCLUDED.closed_at,
         last_correlation_id = EXCLUDED.last_correlation_id,
         updated_at = CURRENT_TIMESTAMP
       RETURNING ${RETURNING_COLUMNS}`,
      [
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          bound.id,
        )
          ? bound.id
          : randomUUID(),
        bound.tenantId,
        bound.clinicId,
        bound.businessDate,
        bound.kind,
        bound.exceptionCode ?? null,
        bound.sourceKind,
        bound.sourceId,
        bound.encounterId,
        bound.patientId,
        bound.status,
        bound.openedAt,
        bound.closedAt ?? null,
        "today-board-projection",
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("Today task projection upsert returned no row.");
    }
    return toRef(row);
  }
}
