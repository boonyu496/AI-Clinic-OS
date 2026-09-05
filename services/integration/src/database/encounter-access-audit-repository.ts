import { createHash, randomUUID } from "node:crypto";
import type {
  EncounterAccessAuditRepository,
  EncounterSummaryReadAuditInput,
} from "../ports/encounter-access-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

export function encounterSummaryReferenceHash(
  input: EncounterSummaryReadAuditInput,
): string {
  return createHash("sha256")
    .update(
      [
        "encounter-summary-viewed",
        input.tenantId,
        input.clinicId,
        input.patientId,
        input.encounterId,
        input.actorId,
        input.actorRole,
        input.correlationId,
      ].join(":"),
    )
    .digest("hex");
}

/**
 * 仅记录敏感接诊摘要读取的标识、主体、范围和引用哈希；
 * 严禁记录患者姓名、FHIR 原文或病历正文。
 */
export class PostgresEncounterAccessAuditRepository implements EncounterAccessAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordEncounterSummaryRead(
    input: EncounterSummaryReadAuditInput,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO workspace_access_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        encounter_id, correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        "ENCOUNTER_SUMMARY_VIEWED",
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId,
        input.correlationId,
        encounterSummaryReferenceHash(input),
      ],
    );
  }
}
