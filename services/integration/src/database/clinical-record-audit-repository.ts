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

  async findNoteOperationOutcome(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    patientId: string;
    encounterId: string;
    operationId: string;
    action: "NOTE_CONFIRM" | "NOTE_CORRECTION";
  }): Promise<{
    status: "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN" | "NOT_FOUND";
    resourceId?: string;
  }> {
    const result = await this.database.query<{
      event_type: string;
      resource_id: string | null;
    }>(
      `SELECT event_type, resource_id
       FROM clinical_record_audit_event
       WHERE tenant_id = $1 AND clinic_id = $2 AND actor_id = $3
         AND patient_id = $4 AND encounter_id = $5
         AND operation_id = $6 AND resource_type = 'EncounterNote'
         AND event_type IN ($7, $8, $9, $10)
       ORDER BY CASE event_type
         WHEN $8 THEN 0 WHEN $9 THEN 1 WHEN $10 THEN 2 ELSE 3 END,
         created_at DESC
       LIMIT 1`,
      [
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.patientId,
        input.encounterId,
        input.operationId,
        `${input.action}:ATTEMPTED`,
        `${input.action}:SUCCEEDED`,
        `${input.action}:OUTCOME_UNKNOWN`,
        `${input.action}:FAILED`,
      ],
    );
    const row = result.rows[0];
    if (!row) return { status: "NOT_FOUND" };
    if (row.event_type === `${input.action}:SUCCEEDED`) {
      return {
        status: "SUCCEEDED",
        ...(row.resource_id ? { resourceId: row.resource_id } : {}),
      };
    }
    if (row.event_type === `${input.action}:FAILED`) {
      return { status: "FAILED" };
    }
    return { status: "OUTCOME_UNKNOWN" };
  }

  async append(input: ClinicalRecordAuditInput): Promise<void> {
    const terminalSuccess = input.outcome === "SUCCEEDED" && input.operationId;
    const inserted = await this.database.query<{ id: string }>(
      `INSERT INTO clinical_record_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        encounter_id, resource_type, resource_id, correlation_id, resource_hash,
        operation_id, failure_code
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ${terminalSuccess ? "ON CONFLICT DO NOTHING RETURNING id" : "RETURNING id"}`,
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
    if (!terminalSuccess || inserted.rows.length > 0) return;

    const existing = await this.database.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      actor_role: string;
      patient_id: string;
      encounter_id: string | null;
      resource_type: string | null;
      resource_id: string | null;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, actor_role, patient_id,
              encounter_id, resource_type, resource_id
       FROM clinical_record_audit_event
       WHERE operation_id = $1 AND event_type = $2`,
      [input.operationId, clinicalRecordEventType(input)],
    );
    const prior = existing.rows[0];
    if (
      !prior ||
      prior.tenant_id !== input.tenantId ||
      prior.clinic_id !== input.clinicId ||
      prior.actor_id !== input.actorId ||
      prior.actor_role !== input.actorRole ||
      prior.patient_id !== input.patientId ||
      prior.encounter_id !== (input.encounterId ?? null) ||
      prior.resource_type !== (input.resourceType ?? null) ||
      prior.resource_id !== (input.resourceId ?? null)
    ) {
      throw new Error(
        "Clinical audit success replay does not match original operation",
      );
    }
  }
}
