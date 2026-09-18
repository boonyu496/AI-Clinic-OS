import { randomUUID } from "node:crypto";
import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileOperationReceipt,
  ClinicMedicalProfileOperationStatus,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
  ClinicMedicalProfileWriteIntent,
  ClinicMedicalProfileWriteIntentStatus,
  ClinicMedicineType,
} from "../domain/clinic-medical-profile.js";
import {
  clinicMedicalProfileOperationStatuses,
  clinicMedicalProfileWriteIntentStatuses,
  isClinicMedicineType,
} from "../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  ClinicMedicalProfileIdempotencyConflictError,
  ClinicMedicalProfileIntentUnavailableError,
  ClinicMedicalProfileOutcomeUnknownError,
  ClinicMedicalProfileWritePendingError,
  type ClinicMedicalProfileRepository,
  type ClinicMedicalProfileSaveInput,
} from "../ports/clinic-medical-profile-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface ProfileRow {
  tenant_id: string;
  clinic_id: string;
  medicine_type: string;
  version: number;
  last_idempotency_key: string;
  last_correlation_id: string;
  updated_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ReceiptRow {
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  idempotency_key: string;
  payload_hash: string;
  status: string;
  medicine_type: string;
  version: number;
  correlation_id: string;
  resource_hash: string;
  created_at: Date | string;
}

interface IntentRow {
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  idempotency_key: string;
  payload_hash: string;
  status: string;
  medicine_type: string;
  expected_version: number;
  correlation_id: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

function toRecord(row: ProfileRow): ClinicMedicalProfileRecord {
  if (!isClinicMedicineType(row.medicine_type)) {
    throw new Error("clinic medical profile medicine_type is invalid");
  }
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    medicineType: row.medicine_type as ClinicMedicineType,
    version: row.version,
    lastIdempotencyKey: row.last_idempotency_key,
    lastCorrelationId: row.last_correlation_id,
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
    updatedBy: row.updated_by,
  };
}

function toReceipt(row: ReceiptRow): ClinicMedicalProfileOperationReceipt {
  if (!isClinicMedicineType(row.medicine_type)) {
    throw new Error("clinic medical profile receipt medicine_type is invalid");
  }
  if (
    !(clinicMedicalProfileOperationStatuses as readonly string[]).includes(
      row.status,
    )
  ) {
    throw new Error("clinic medical profile receipt status is invalid");
  }
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    actorId: row.actor_id,
    idempotencyKey: row.idempotency_key,
    payloadHash: row.payload_hash,
    status: row.status as ClinicMedicalProfileOperationStatus,
    medicineType: row.medicine_type,
    version: row.version,
    correlationId: row.correlation_id,
    resourceHash: row.resource_hash,
    createdAt: asIso(row.created_at),
  };
}

function toIntent(row: IntentRow): ClinicMedicalProfileWriteIntent {
  if (!isClinicMedicineType(row.medicine_type)) {
    throw new Error("clinic medical profile intent medicine_type is invalid");
  }
  if (
    !(clinicMedicalProfileWriteIntentStatuses as readonly string[]).includes(
      row.status,
    )
  ) {
    throw new Error("clinic medical profile intent status is invalid");
  }
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    actorId: row.actor_id,
    idempotencyKey: row.idempotency_key,
    payloadHash: row.payload_hash,
    status: row.status as ClinicMedicalProfileWriteIntentStatus,
    medicineType: row.medicine_type,
    expectedVersion: row.expected_version,
    correlationId: row.correlation_id,
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function recordFromReceipt(
  receipt: ClinicMedicalProfileOperationReceipt,
): ClinicMedicalProfileRecord {
  return {
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    medicineType: receipt.medicineType,
    version: receipt.version,
    lastIdempotencyKey: receipt.idempotencyKey,
    lastCorrelationId: receipt.correlationId,
    createdAt: receipt.createdAt,
    updatedAt: receipt.createdAt,
    updatedBy: receipt.actorId,
  };
}

function sameOperation(
  intent: ClinicMedicalProfileWriteIntent,
  input: ClinicMedicalProfileSaveInput,
): boolean {
  return (
    intent.actorId === input.audit.actorId &&
    intent.idempotencyKey === input.record.lastIdempotencyKey
  );
}

const intentSelect = `SELECT tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
              status, medicine_type, expected_version, correlation_id,
              created_at, updated_at
         FROM clinic_medical_profile_write_intent
        WHERE tenant_id = $1 AND clinic_id = $2`;

const receiptSelect = `SELECT tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
              status, medicine_type, version, correlation_id, resource_hash,
              created_at
         FROM clinic_medical_profile_operation_receipt`;

export class PostgresClinicMedicalProfileRepository implements ClinicMedicalProfileRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null> {
    const result = await this.database.query<ProfileRow>(
      `SELECT tenant_id, clinic_id, medicine_type, version,
              last_idempotency_key, last_correlation_id, updated_by,
              created_at, updated_at
         FROM clinic_medical_profile
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [scope.tenantId, scope.clinicId],
    );
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  }

  async findPendingWrite(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileWriteIntent | null> {
    const result = await this.database.query<IntentRow>(intentSelect, [
      scope.tenantId,
      scope.clinicId,
    ]);
    const row = result.rows[0];
    return row ? toIntent(row) : null;
  }

  async findReceipt(input: {
    scope: ClinicMedicalProfileScope;
    actorId?: string;
    idempotencyKey: string;
  }): Promise<ClinicMedicalProfileOperationReceipt | null> {
    const result = input.actorId
      ? await this.database.query<ReceiptRow>(
          `${receiptSelect}
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND idempotency_key = $4`,
          [
            input.scope.tenantId,
            input.scope.clinicId,
            input.actorId,
            input.idempotencyKey,
          ],
        )
      : await this.database.query<ReceiptRow>(
          `${receiptSelect}
        WHERE tenant_id = $1 AND clinic_id = $2
          AND idempotency_key = $3
        ORDER BY created_at DESC`,
          [input.scope.tenantId, input.scope.clinicId, input.idempotencyKey],
        );
    const row = result.rows[0];
    return row ? toReceipt(row) : null;
  }

  async saveWithAudit(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<ClinicMedicalProfileRecord> {
    let gate:
      | { kind: "proceed" }
      | { kind: "replay"; record: ClinicMedicalProfileRecord };
    try {
      gate = await this.registerIntent(input);
    } catch (error) {
      if (
        error instanceof ClinicMedicalProfileWritePendingError ||
        error instanceof ClinicMedicalProfileOutcomeUnknownError ||
        error instanceof ClinicMedicalProfileIdempotencyConflictError ||
        error instanceof ClinicMedicalProfileClinicMissingError ||
        error instanceof ClinicMedicalProfileIntentUnavailableError
      ) {
        throw error;
      }
      throw new ClinicMedicalProfileIntentUnavailableError();
    }
    if (gate.kind === "replay") {
      return gate.record;
    }
    try {
      const saved = await this.writeProfileTransaction(input);
      try {
        await this.clearOwnInProgressIntent(input);
      } catch {
        // Confirmed COMMIT already happened. Keep the clinic gate
        // fail-closed rather than claiming the write failed.
      }
      return saved;
    } catch (error) {
      if (error instanceof ClinicMedicalProfileOutcomeUnknownError) {
        throw error;
      }
      if (error instanceof SqlTransactionCommitUnknownError) {
        await this.markIntentUnknown(input).catch(() => undefined);
        await this.rememberUnknownReceipt(input).catch(() => undefined);
        throw new ClinicMedicalProfileOutcomeUnknownError();
      }
      await this.clearOwnInProgressIntent(input).catch(() => undefined);
      if (
        error instanceof ClinicMedicalProfileConflictError ||
        error instanceof ClinicMedicalProfileClinicMissingError ||
        error instanceof ClinicMedicalProfileAuditWriteError ||
        error instanceof ClinicMedicalProfileIdempotencyConflictError
      ) {
        throw error;
      }
      throw new ClinicMedicalProfileAuditWriteError();
    }
  }

  private async writeProfileTransaction(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<ClinicMedicalProfileRecord> {
    return this.database.transaction(async (trx) => {
      await lockRegistryParent(trx, input.record);
      const existingReceipt = await selectReceiptForUpdate(trx, input);
      if (existingReceipt) {
        if (existingReceipt.payloadHash !== input.payloadHash) {
          throw new ClinicMedicalProfileIdempotencyConflictError();
        }
        if (existingReceipt.status === "OUTCOME_UNKNOWN") {
          throw new ClinicMedicalProfileOutcomeUnknownError();
        }
        return recordFromReceipt(existingReceipt);
      }
      const current = await trx.query<ProfileRow>(
        `SELECT tenant_id, clinic_id, medicine_type, version,
                  last_idempotency_key, last_correlation_id, updated_by,
                  created_at, updated_at
             FROM clinic_medical_profile
            WHERE tenant_id = $1 AND clinic_id = $2
            FOR UPDATE`,
        [input.record.tenantId, input.record.clinicId],
      );
      const existing = current.rows[0];
      if ((existing?.version ?? 0) !== input.expectedVersion) {
        throw new ClinicMedicalProfileConflictError();
      }
      const upserted = await trx.query<ProfileRow>(
        `INSERT INTO clinic_medical_profile (
             tenant_id, clinic_id, medicine_type, version,
             last_idempotency_key, last_correlation_id, updated_by,
             created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (tenant_id, clinic_id)
           DO UPDATE SET
             medicine_type = EXCLUDED.medicine_type,
             version = EXCLUDED.version,
             last_idempotency_key = EXCLUDED.last_idempotency_key,
             last_correlation_id = EXCLUDED.last_correlation_id,
             updated_by = EXCLUDED.updated_by,
             updated_at = EXCLUDED.updated_at
           WHERE clinic_medical_profile.version = $10
           RETURNING tenant_id, clinic_id, medicine_type, version,
                     last_idempotency_key, last_correlation_id, updated_by,
                     created_at, updated_at`,
        [
          input.record.tenantId,
          input.record.clinicId,
          input.record.medicineType,
          input.record.version,
          input.record.lastIdempotencyKey,
          input.record.lastCorrelationId,
          input.record.updatedBy,
          input.record.createdAt,
          input.record.updatedAt,
          input.expectedVersion,
        ],
      );
      if (!upserted.rows[0]) {
        throw new ClinicMedicalProfileConflictError();
      }
      await insertAudit(trx, input.audit);
      await insertReceipt(trx, {
        tenantId: input.record.tenantId,
        clinicId: input.record.clinicId,
        actorId: input.audit.actorId,
        idempotencyKey: input.record.lastIdempotencyKey,
        payloadHash: input.payloadHash,
        status: "SUCCEEDED",
        medicineType: input.record.medicineType,
        version: input.record.version,
        correlationId: input.audit.correlationId,
        resourceHash: input.audit.resourceHash,
        createdAt: input.record.updatedAt,
      });
      return toRecord(upserted.rows[0]);
    });
  }

  private async registerIntent(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<
    { kind: "proceed" } | { kind: "replay"; record: ClinicMedicalProfileRecord }
  > {
    try {
      return await this.database.transaction(async (trx) => {
        await lockRegistryParent(trx, input.record);
        const locked = await trx.query<IntentRow>(
          `${intentSelect} FOR UPDATE`,
          [input.record.tenantId, input.record.clinicId],
        );
        const pending = locked.rows[0] ? toIntent(locked.rows[0]) : null;
        if (pending) {
          return this.decidePending(pending, input, trx);
        }
        const existingReceipt = await selectReceiptForUpdate(trx, input);
        if (existingReceipt) {
          if (existingReceipt.payloadHash !== input.payloadHash) {
            throw new ClinicMedicalProfileIdempotencyConflictError();
          }
          if (existingReceipt.status === "OUTCOME_UNKNOWN") {
            throw new ClinicMedicalProfileOutcomeUnknownError();
          }
          return {
            kind: "replay" as const,
            record: recordFromReceipt(existingReceipt),
          };
        }
        await trx.query(
          `INSERT INTO clinic_medical_profile_write_intent (
             tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
             status, medicine_type, expected_version, correlation_id,
             created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            input.record.tenantId,
            input.record.clinicId,
            input.audit.actorId,
            input.record.lastIdempotencyKey,
            input.payloadHash,
            "IN_PROGRESS",
            input.record.medicineType,
            input.expectedVersion,
            input.audit.correlationId,
            input.record.updatedAt,
            input.record.updatedAt,
          ],
        );
        return { kind: "proceed" as const };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const pending = await this.findPendingWrite(input.record);
        if (pending) {
          return this.decidePending(pending, input);
        }
        throw new ClinicMedicalProfileWritePendingError();
      }
      throw error;
    }
  }

  private async decidePending(
    pending: ClinicMedicalProfileWriteIntent,
    input: ClinicMedicalProfileSaveInput,
    trx?: SqlExecutor,
  ): Promise<
    { kind: "proceed" } | { kind: "replay"; record: ClinicMedicalProfileRecord }
  > {
    if (!sameOperation(pending, input)) {
      throw new ClinicMedicalProfileWritePendingError(
        "clinic medical profile has an unresolved write",
        pending,
      );
    }
    if (pending.payloadHash !== input.payloadHash) {
      throw new ClinicMedicalProfileIdempotencyConflictError();
    }
    const receipt = trx
      ? await selectReceiptForUpdate(trx, input)
      : await this.findReceipt({
          scope: input.record,
          actorId: input.audit.actorId,
          idempotencyKey: input.record.lastIdempotencyKey,
        });
    if (receipt?.status === "SUCCEEDED") {
      return { kind: "replay", record: recordFromReceipt(receipt) };
    }
    throw new ClinicMedicalProfileOutcomeUnknownError();
  }

  private async clearOwnInProgressIntent(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<void> {
    await this.database.query(
      `DELETE FROM clinic_medical_profile_write_intent
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND idempotency_key = $4
          AND status = 'IN_PROGRESS'`,
      [
        input.record.tenantId,
        input.record.clinicId,
        input.audit.actorId,
        input.record.lastIdempotencyKey,
      ],
    );
  }

  private async markIntentUnknown(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<void> {
    await this.database.query(
      `UPDATE clinic_medical_profile_write_intent
          SET status = 'OUTCOME_UNKNOWN', updated_at = $5
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND idempotency_key = $4`,
      [
        input.record.tenantId,
        input.record.clinicId,
        input.audit.actorId,
        input.record.lastIdempotencyKey,
        input.record.updatedAt,
      ],
    );
  }

  private async rememberUnknownReceipt(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO clinic_medical_profile_operation_receipt (
         tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
         status, medicine_type, version, correlation_id, resource_hash,
         created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tenant_id, clinic_id, actor_id, idempotency_key)
       DO NOTHING`,
      [
        input.record.tenantId,
        input.record.clinicId,
        input.audit.actorId,
        input.record.lastIdempotencyKey,
        input.payloadHash,
        "OUTCOME_UNKNOWN",
        input.record.medicineType,
        input.record.version,
        input.audit.correlationId,
        input.audit.resourceHash,
        input.record.updatedAt,
      ],
    );
  }
}

async function lockRegistryParent(
  trx: SqlExecutor,
  scope: { tenantId: string; clinicId: string },
): Promise<void> {
  const parent = await trx.query<{
    tenant_id: string;
    clinic_id: string;
  }>(
    `SELECT tenant_id, clinic_id
       FROM platform_clinic_registry
      WHERE tenant_id = $1 AND clinic_id = $2
      FOR UPDATE`,
    [scope.tenantId, scope.clinicId],
  );
  if (!parent.rows[0]) {
    throw new ClinicMedicalProfileClinicMissingError();
  }
}

async function selectReceiptForUpdate(
  trx: SqlExecutor,
  input: ClinicMedicalProfileSaveInput,
): Promise<ClinicMedicalProfileOperationReceipt | null> {
  const receiptRows = await trx.query<ReceiptRow>(
    `${receiptSelect}
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND idempotency_key = $4
        FOR UPDATE`,
    [
      input.record.tenantId,
      input.record.clinicId,
      input.audit.actorId,
      input.record.lastIdempotencyKey,
    ],
  );
  return receiptRows.rows[0] ? toReceipt(receiptRows.rows[0]) : null;
}

async function insertAudit(
  database: SqlExecutor,
  audit: ClinicMedicalProfileAuditInput,
): Promise<void> {
  await database.query(
    `INSERT INTO clinic_medical_profile_audit_event (
      id, event_type, actor_id, actor_role, tenant_id, clinic_id,
      medicine_type, version, correlation_id, resource_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      randomUUID(),
      audit.eventType,
      audit.actorId,
      audit.actorRole,
      audit.tenantId,
      audit.clinicId,
      audit.medicineType,
      audit.version,
      audit.correlationId,
      audit.resourceHash,
    ],
  );
}

async function insertReceipt(
  database: SqlExecutor,
  receipt: ClinicMedicalProfileOperationReceipt,
): Promise<void> {
  await database.query(
    `INSERT INTO clinic_medical_profile_operation_receipt (
       tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
       status, medicine_type, version, correlation_id, resource_hash,
       created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      receipt.tenantId,
      receipt.clinicId,
      receipt.actorId,
      receipt.idempotencyKey,
      receipt.payloadHash,
      receipt.status,
      receipt.medicineType,
      receipt.version,
      receipt.correlationId,
      receipt.resourceHash,
      receipt.createdAt,
    ],
  );
}
