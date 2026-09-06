import { createHash, randomUUID } from "node:crypto";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function clinicalRecordReferenceHash(input: ClinicalRecordAuditInput): string {
  return createHash("sha256")
    .update(
      [
        input.action,
        input.outcome,
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId ?? "",
        input.resourceType ?? "",
        input.resourceId ?? "",
        input.idempotencyKey ?? "",
        input.correlationId,
      ].join(":"),
    )
    .digest("hex");
}

function clinicalRecordEventType(input: ClinicalRecordAuditInput): string {
  return `${input.action}:${input.outcome}`;
}

/**
 * 临床记录审计只记录动作、结果、作用域与引用哈希；
 * 不记录生命体征数值、过敏原文、病历正文或任何患者标识以外的临床数据。
 */
export class PostgresClinicalRecordAuditRepository implements ClinicalRecordAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async append(input: ClinicalRecordAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO clinical_record_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        encounter_id, resource_type, resource_id, correlation_id, resource_hash,
        operation_id, failure_code
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        clinicalRecordEventType(input),
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId ?? null,
        input.resourceType ?? null,
        input.resourceId ?? null,
        input.correlationId,
        clinicalRecordReferenceHash(input),
        input.operationId ?? null,
        input.failureCode ?? null,
      ],
    );
  }
}
