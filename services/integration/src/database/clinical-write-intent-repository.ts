import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../errors.js";
import type {
  BeginClinicalWriteInput,
  ClinicalWriteFailureInput,
  ClinicalWriteIntent,
  ClinicalWriteIntentRepository,
  ClinicalWriteOperation,
  ClinicalWriteRecoveryCandidate,
  ClinicalWriteSuccessInput,
} from "../ports/clinical-write-intent-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface IntentRow {
  id: string;
  idempotency_reference: string;
  payload_hash: string;
  status: ClinicalWriteIntent["status"];
  resource_type: ClinicalWriteIntent["resourceType"] | null;
  resource_id: string | null;
  resource_version: string | null;
  last_error_code: string | null;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function idempotencyReference(input: BeginClinicalWriteInput): string {
  return sha256(
    [
      WriteAuditSchemaVersion,
      input.operation,
      input.context.tenantId,
      input.context.clinicId,
      input.idempotencyKey,
    ].join(":"),
  );
}

const WriteAuditSchemaVersion = "aci-0114-v1";

function writeIntentEventType(operation: ClinicalWriteOperation): string {
  if (operation.startsWith("VITAL_SIGN")) return "VITAL_SIGN_WRITE_INTENT";
  if (operation === "CONDITION_CONFIRM")
    return "CONDITION_CONFIRM_WRITE_INTENT";
  if (operation === "CONDITION_VOID") return "CONDITION_VOID_WRITE_INTENT";
  if (operation === "ENCOUNTER_COMPLETE") {
    return "ENCOUNTER_COMPLETION_WRITE_INTENT";
  }
  return "ALLERGY_WRITE_INTENT";
}

function toIntent(row: IntentRow): ClinicalWriteIntent {
  return {
    id: row.id,
    idempotencyReference: row.idempotency_reference,
    isReplay: true,
    status: row.status,
    ...(row.resource_type ? { resourceType: row.resource_type } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    ...(row.resource_version ? { resourceVersion: row.resource_version } : {}),
    ...(row.last_error_code ? { errorCode: row.last_error_code } : {}),
  };
}

async function selectIntent(
  database: SqlExecutor,
  input: BeginClinicalWriteInput,
  reference: string,
): Promise<IntentRow | undefined> {
  const result = await database.query<IntentRow>(
    `SELECT id, idempotency_reference, payload_hash, status, resource_type,
       resource_id, resource_version, last_error_code
     FROM clinical_write_intent
     WHERE tenant_id = $1 AND clinic_id = $2 AND operation = $3
       AND idempotency_reference = $4`,
    [
      input.context.tenantId,
      input.context.clinicId,
      input.operation,
      reference,
    ],
  );
  return result.rows[0];
}

function auditReferenceHash(
  values: readonly (string | null | undefined)[],
): string {
  return sha256(values.map((value) => value ?? "").join(":"));
}

export class PostgresClinicalWriteIntentRepository implements ClinicalWriteIntentRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async begin(input: BeginClinicalWriteInput): Promise<ClinicalWriteIntent> {
    return this.database.transaction(async (transaction) => {
      const reference = idempotencyReference(input);
      const existing = await selectIntent(transaction, input, reference);
      if (existing) {
        if (existing.payload_hash !== input.payloadHash) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键已绑定到不同请求，未执行临床写入。",
            false,
          );
        }
        return toIntent(existing);
      }

      const id = randomUUID();
      const inserted = await transaction.query<{ id: string }>(
        `INSERT INTO clinical_write_intent (
          id, tenant_id, clinic_id, operation, patient_id, encounter_id,
          actor_id, actor_role, correlation_id, idempotency_reference,
          payload_hash, status, previous_version, previous_resource_hash,
          reason_code, reason_text_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING', $12, $13, $14, $15)
        ON CONFLICT (tenant_id, clinic_id, operation, idempotency_reference)
        DO NOTHING RETURNING id`,
        [
          id,
          input.context.tenantId,
          input.context.clinicId,
          input.operation,
          input.patientId,
          input.encounterId ?? null,
          input.actorId,
          input.actorRole,
          input.correlationId,
          reference,
          input.payloadHash,
          input.previousVersion ?? null,
          input.previousResourceHash ?? null,
          input.reasonCode ?? null,
          input.reasonTextHash ?? null,
        ],
      );
      if (!inserted.rows[0]) {
        const raced = await selectIntent(transaction, input, reference);
        if (!raced) {
          throw new Error(
            "Clinical write intent conflict could not be resolved.",
          );
        }
        if (raced.payload_hash !== input.payloadHash) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键已绑定到不同请求，未执行临床写入。",
            false,
          );
        }
        return toIntent(raced);
      }
      await transaction.query(
        `INSERT INTO clinical_write_audit_event (
          id, intent_id, tenant_id, clinic_id, event_type, actor_id,
          actor_role, patient_id, encounter_id, correlation_id, result,
          resource_hash, previous_version, previous_resource_hash,
          reason_code, reason_text_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'INTENT_RECORDED', $11, $12, $13, $14, $15)`,
        [
          randomUUID(),
          id,
          input.context.tenantId,
          input.context.clinicId,
          writeIntentEventType(input.operation),
          input.actorId,
          input.actorRole,
          input.patientId,
          input.encounterId ?? null,
          input.correlationId,
          auditReferenceHash([
            id,
            reference,
            input.payloadHash,
            input.previousVersion,
            input.reasonCode,
          ]),
          input.previousVersion ?? null,
          input.previousResourceHash ?? null,
          input.reasonCode ?? null,
          input.reasonTextHash ?? null,
        ],
      );
      return {
        id,
        idempotencyReference: reference,
        isReplay: false,
        status: "PENDING",
      };
    });
  }

  async recordSuccess(input: ClinicalWriteSuccessInput): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const scope = await this.lockIntent(transaction, input.intentId);
      if (scope.status === "SUCCEEDED") return;
      const previousVersion =
        input.previousVersion ?? scope.previous_version ?? null;
      const previousResourceHash =
        input.previousResourceHash ?? scope.previous_resource_hash ?? null;
      const reasonCode = input.reasonCode ?? scope.reason_code ?? null;
      const reasonTextHash =
        input.reasonTextHash ?? scope.reason_text_hash ?? null;

      await transaction.query(
        `INSERT INTO clinical_write_audit_event (
          id, intent_id, tenant_id, clinic_id, event_type, actor_id,
          actor_role, patient_id, encounter_id, correlation_id, resource_type,
          resource_id, resource_version, result, resource_hash,
          previous_version, previous_resource_hash, reason_code, reason_text_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'SUCCEEDED', $14, $15, $16, $17, $18)`,
        [
          randomUUID(),
          input.intentId,
          scope.tenant_id,
          scope.clinic_id,
          input.eventType,
          scope.actor_id,
          scope.actor_role,
          scope.patient_id,
          scope.encounter_id,
          input.correlationId,
          input.resourceType,
          input.resourceId,
          input.resourceVersion,
          auditReferenceHash([
            input.intentId,
            input.eventType,
            input.resourceType,
            input.resourceId,
            input.resourceVersion,
          ]),
          previousVersion,
          previousResourceHash,
          reasonCode,
          reasonTextHash,
        ],
      );
      await transaction.query(
        `UPDATE clinical_write_intent SET status = 'SUCCEEDED', resource_type = $2,
          resource_id = $3, resource_version = $4, last_error_code = NULL,
          previous_version = COALESCE($5, previous_version),
          previous_resource_hash = COALESCE($6, previous_resource_hash),
          reason_code = COALESCE($7, reason_code),
          reason_text_hash = COALESCE($8, reason_text_hash),
          updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [
          input.intentId,
          input.resourceType,
          input.resourceId,
          input.resourceVersion,
          previousVersion,
          previousResourceHash,
          reasonCode,
          reasonTextHash,
        ],
      );
    });
  }

  async recordFailure(input: ClinicalWriteFailureInput): Promise<void> {
    await this.recordTerminal(input, "FAILED");
  }

  async markOutcomeUnknown(input: ClinicalWriteFailureInput): Promise<void> {
    await this.recordTerminal(input, "OUTCOME_UNKNOWN");
  }

  async listOutstanding(
    limit: number,
  ): Promise<ClinicalWriteRecoveryCandidate[]> {
    const result = await this.database.query<{
      id: string;
      tenant_id: string;
      clinic_id: string;
      operation: ClinicalWriteRecoveryCandidate["operation"];
      patient_id: string;
      encounter_id: string | null;
      idempotency_reference: string;
    }>(
      `SELECT id, tenant_id, clinic_id, operation, patient_id, encounter_id,
        idempotency_reference
       FROM clinical_write_intent
       WHERE status IN ('PENDING', 'OUTCOME_UNKNOWN')
       ORDER BY updated_at ASC
       LIMIT $1`,
      [limit],
    );
    return result.rows.map((row) => ({
      intentId: row.id,
      context: { tenantId: row.tenant_id, clinicId: row.clinic_id },
      operation: row.operation,
      patientId: row.patient_id,
      ...(row.encounter_id ? { encounterId: row.encounter_id } : {}),
      idempotencyReference: row.idempotency_reference,
    }));
  }

  private async recordTerminal(
    input: ClinicalWriteFailureInput,
    status: "FAILED" | "OUTCOME_UNKNOWN",
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const scope = await this.lockIntent(transaction, input.intentId);
      if (scope.status !== "PENDING") return;
      await transaction.query(
        `INSERT INTO clinical_write_audit_event (
          id, intent_id, tenant_id, clinic_id, event_type, actor_id,
          actor_role, patient_id, encounter_id, correlation_id, result,
          resource_hash, previous_version, previous_resource_hash,
          reason_code, reason_text_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          randomUUID(),
          input.intentId,
          scope.tenant_id,
          scope.clinic_id,
          writeIntentEventType(scope.operation as ClinicalWriteOperation),
          scope.actor_id,
          scope.actor_role,
          scope.patient_id,
          scope.encounter_id,
          input.correlationId,
          status,
          auditReferenceHash([input.intentId, status, input.errorCode]),
          scope.previous_version,
          scope.previous_resource_hash,
          scope.reason_code,
          scope.reason_text_hash,
        ],
      );
      await transaction.query(
        `UPDATE clinical_write_intent SET status = $2, last_error_code = $3,
          updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [input.intentId, status, input.errorCode],
      );
    });
  }

  private async lockIntent(
    database: SqlExecutor,
    intentId: string,
  ): Promise<{
    tenant_id: string;
    clinic_id: string;
    actor_id: string;
    actor_role: string;
    patient_id: string;
    encounter_id: string | null;
    operation: string;
    status: ClinicalWriteIntent["status"];
    previous_version: string | null;
    previous_resource_hash: string | null;
    reason_code: string | null;
    reason_text_hash: string | null;
  }> {
    const result = await database.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      actor_role: string;
      patient_id: string;
      encounter_id: string | null;
      operation: string;
      status: ClinicalWriteIntent["status"];
      previous_version: string | null;
      previous_resource_hash: string | null;
      reason_code: string | null;
      reason_text_hash: string | null;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, actor_role, patient_id,
        encounter_id, operation, status, previous_version,
        previous_resource_hash, reason_code, reason_text_hash
      FROM clinical_write_intent
      WHERE id = $1 FOR UPDATE`,
      [intentId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Clinical write intent is missing.");
    return row;
  }
}
