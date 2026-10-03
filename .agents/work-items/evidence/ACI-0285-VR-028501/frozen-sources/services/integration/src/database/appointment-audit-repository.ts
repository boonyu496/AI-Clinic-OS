import { createHash, randomUUID } from "node:crypto";
import type {
  AppointmentAuditInput,
  AppointmentAuditRepository,
} from "../ports/appointment-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function referenceHash(input: AppointmentAuditInput): string {
  return createHash("sha256")
    .update(
      [
        input.action,
        input.outcome,
        input.context.tenantId,
        input.context.clinicId,
        input.actorId,
        input.actorRole,
        input.patientId ?? "",
        input.appointmentId ?? "",
        input.idempotencyKey ?? "",
        input.correlationId,
      ].join(":"),
    )
    .digest("hex");
}

export class PostgresAppointmentAuditRepository implements AppointmentAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(input: AppointmentAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO appointment_audit_event (
        id, tenant_id, clinic_id, event_type, outcome, actor_id, actor_role,
        patient_id, appointment_id, correlation_id, resource_hash, failure_code
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        input.action,
        input.outcome,
        input.actorId,
        input.actorRole,
        input.patientId ?? null,
        input.appointmentId ?? null,
        input.correlationId,
        referenceHash(input),
        input.failureCode ?? null,
      ],
    );
  }
}
