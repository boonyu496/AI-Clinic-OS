import { createHash, randomUUID } from "node:crypto";
import type {
  ClinicalAccessAuditRepository,
  ClinicalReadAuditInput,
} from "../ports/clinical-access-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

export function clinicalReadReferenceHash(
  input: ClinicalReadAuditInput,
): string {
  return createHash("sha256")
    .update(
      [
        input.eventType,
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.encounterId ?? "",
        input.actorId,
        input.actorRole,
        input.correlationId,
        [...input.resourceIds].sort().join(","),
      ].join(":"),
    )
    .digest("hex");
}

export class PostgresClinicalAccessAuditRepository implements ClinicalAccessAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordRead(input: ClinicalReadAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO clinical_access_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role,
        patient_id, encounter_id, correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        input.eventType,
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId ?? null,
        input.correlationId,
        clinicalReadReferenceHash(input),
      ],
    );
  }
}
