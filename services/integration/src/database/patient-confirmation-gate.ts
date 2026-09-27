import type { SqlExecutor } from "./encounter-note-repository.js";
import { PostgresPatientConfirmationAuditRepository } from "./patient-confirmation-audit-repository.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import { createHash } from "node:crypto";
import type {
  PatientConfirmationAppointmentAttachInput,
  PatientConfirmationAppointmentBindingInput,
  PatientConfirmationBoundEncounterLookupInput,
  PatientConfirmationEncounterAttachInput,
  PatientConfirmationEncounterBindingInput,
  PatientConfirmationIssueInput,
  PatientConfirmationReceipt,
} from "../domain/patient-confirmation.js";
import { AppError } from "../errors.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";

const RECEIPT_TTL_MS = 5 * 60 * 1000;

interface ReceiptRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  patient_id: string;
  encounter_idempotency_key_hash: string | null;
  encounter_id: string | null;
  appointment_idempotency_key_hash: string | null;
  appointment_id: string | null;
  expires_at: Date | string;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function issueKeyHash(input: PatientConfirmationIssueInput): string {
  return hashKey(
    [
      input.context.tenantId,
      input.context.clinicId,
      input.actorId,
      input.patientId,
      input.idempotencyKey,
    ].join(":"),
  );
}

function expiryTime(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function asReceipt(row: ReceiptRow): PatientConfirmationReceipt {
  const expiresAt =
    row.expires_at instanceof Date
      ? row.expires_at.toISOString()
      : new Date(row.expires_at).toISOString();
  return {
    id: row.id,
    patientId: row.patient_id,
    expiresAt,
  };
}

function isExpired(row: ReceiptRow, now: Date): boolean {
  return expiryTime(row.expires_at) <= now.getTime();
}

/**
 * Durable workflow gate. Stores no demographics, search criteria or FHIR
 * resources. Production HTTP must use this adapter, not the in-memory gate.
 */
export class PostgresPatientConfirmationGate implements PatientConfirmationGate {
  constructor(
    private readonly database: TransactionalSqlExecutor,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async withAuditTransaction<T>(
    work: (
      gate: PatientConfirmationGate,
      audit: PatientConfirmationAuditRepository,
    ) => Promise<T>,
  ): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const scopedDatabase: TransactionalSqlExecutor = {
        query: (text, values) => transaction.query(text, values),
        transaction: (nestedWork) => nestedWork(transaction),
      };
      return work(
        new PostgresPatientConfirmationGate(scopedDatabase, this.now),
        new PostgresPatientConfirmationAuditRepository(transaction),
      );
    });
  }

  async readConfirmationRequest(
    input: Omit<PatientConfirmationIssueInput, "confirmationId">,
  ): Promise<PatientConfirmationReceipt | undefined> {
    const hash = issueKeyHash({ ...input, confirmationId: "lookup-only" });
    return this.database.transaction(async (transaction) => {
      await transaction.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [hash],
      );
      const found = await transaction.query<ReceiptRow>(
        `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
                encounter_idempotency_key_hash, encounter_id,
                appointment_idempotency_key_hash, appointment_id, expires_at
         FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND issue_key_hash = $3
           AND EXISTS (SELECT 1 FROM patient_confirmation_audit_event a
             WHERE a.tenant_id = patient_confirmation_receipt.tenant_id
               AND a.clinic_id = patient_confirmation_receipt.clinic_id
               AND a.confirmation_id = patient_confirmation_receipt.id
               AND a.actor_id = patient_confirmation_receipt.actor_id
               AND a.patient_id = patient_confirmation_receipt.patient_id
               AND a.event_type = 'PATIENT_CONFIRMATION_RECORDED')`,
        [input.context.tenantId, input.context.clinicId, hash],
      );
      const row = found.rows[0];
      if (
        row &&
        (row.actor_id !== input.actorId || row.patient_id !== input.patientId)
      )
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "患者确认操作键冲突。",
          false,
        );
      return row ? asReceipt(row) : undefined;
    });
  }

  async readEncounterRequest(
    input: PatientConfirmationEncounterBindingInput,
  ): Promise<{ encounterId: string | null }> {
    const found = await this.database.query<ReceiptRow>(
      `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
              encounter_idempotency_key_hash, encounter_id,
              appointment_idempotency_key_hash, appointment_id, expires_at
       FROM patient_confirmation_receipt
       WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
      [input.context.tenantId, input.context.clinicId, input.confirmationId],
    );
    const row = found.rows[0];
    if (
      !row ||
      row.actor_id !== input.actorId ||
      row.patient_id !== input.patientId ||
      row.encounter_idempotency_key_hash !==
        hashKey(input.encounterIdempotencyKey)
    ) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "未找到当前用户与患者的原接诊操作，请保留原操作键核对。",
        false,
      );
    }
    await this.requireConfirmationAudit(this.database, row);
    const bindingAudit = await this.database.query<{ id: string }>(
      `SELECT id FROM patient_confirmation_audit_event
       WHERE tenant_id = $1 AND clinic_id = $2 AND confirmation_id = $3
         AND actor_id = $4 AND patient_id = $5
         AND event_type = 'PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST'`,
      [row.tenant_id, row.clinic_id, row.id, row.actor_id, row.patient_id],
    );
    if (!bindingAudit.rows.length)
      throw new AppError(
        409,
        "ENCOUNTER_START_OUTCOME_UNKNOWN",
        "原接诊绑定缺少审计证据，请保留原操作交由受控核对。",
        false,
      );
    return { encounterId: row.encounter_id };
  }

  private async requireConfirmationAudit(
    transaction: SqlExecutor,
    row: ReceiptRow,
  ): Promise<void> {
    const audited = await transaction.query<{ id: string }>(
      `SELECT id FROM patient_confirmation_audit_event
       WHERE tenant_id = $1 AND clinic_id = $2 AND confirmation_id = $3
         AND actor_id = $4 AND patient_id = $5 AND event_type = 'PATIENT_CONFIRMATION_RECORDED'`,
      [row.tenant_id, row.clinic_id, row.id, row.actor_id, row.patient_id],
    );
    if (!audited.rows.length)
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "患者确认尚未完成审计，不得使用此回执。",
        false,
      );
  }

  async issue(
    input: PatientConfirmationIssueInput,
  ): Promise<PatientConfirmationReceipt> {
    const now = this.now();
    const issueHash = issueKeyHash(input);

    return this.database.transaction(async (transaction) => {
      await transaction.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [issueHash],
      );
      const existing = await transaction.query<ReceiptRow>(
        `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
                encounter_idempotency_key_hash, encounter_id,
                appointment_idempotency_key_hash, appointment_id, expires_at
         FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND issue_key_hash = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, issueHash],
      );
      const row = existing.rows[0];
      if (
        row &&
        (row.actor_id !== input.actorId || row.patient_id !== input.patientId)
      )
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "患者确认操作键冲突。",
          false,
        );
      if (
        row &&
        (!isExpired(row, now) ||
          row.encounter_idempotency_key_hash ||
          row.appointment_idempotency_key_hash)
      ) {
        return asReceipt(row);
      }
      if (row) {
        await transaction.query(
          `DELETE FROM patient_confirmation_receipt
           WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
          [input.context.tenantId, input.context.clinicId, row.id],
        );
      }

      const expiresAt = new Date(now.getTime() + RECEIPT_TTL_MS);
      await transaction.query(
        `INSERT INTO patient_confirmation_receipt (
           id, tenant_id, clinic_id, actor_id, patient_id,
           issue_key_hash, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          input.confirmationId,
          input.context.tenantId,
          input.context.clinicId,
          input.actorId,
          input.patientId,
          issueHash,
          expiresAt,
        ],
      );
      return {
        id: input.confirmationId,
        patientId: input.patientId,
        expiresAt: expiresAt.toISOString(),
      };
    });
  }

  async bindToEncounter(
    input: PatientConfirmationEncounterBindingInput,
  ): Promise<void> {
    const now = this.now();
    const encounterKeyHash = hashKey(input.encounterIdempotencyKey);

    await this.database.transaction(async (transaction) => {
      await transaction.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [
          JSON.stringify([
            input.context.tenantId,
            input.context.clinicId,
            input.encounterIdempotencyKey,
          ]),
        ],
      );
      await transaction.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [
          JSON.stringify([
            input.context.tenantId,
            input.context.clinicId,
            input.actorId,
            input.patientId,
          ]),
        ],
      );
      const pending = await transaction.query<ReceiptRow>(
        `SELECT id FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND actor_id = $3 AND patient_id = $4
           AND encounter_idempotency_key_hash IS NOT NULL AND encounter_id IS NULL AND id <> $5`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.actorId,
          input.patientId,
          input.confirmationId,
        ],
      );
      if (pending.rows.length)
        throw new AppError(
          409,
          "ENCOUNTER_START_OUTCOME_UNKNOWN",
          "此患者尚有未核实的接诊操作，请先核对原操作。",
          false,
        );
      const operation = await transaction.query<ReceiptRow>(
        `SELECT id, patient_id, actor_id FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_idempotency_key_hash = $3`,
        [input.context.tenantId, input.context.clinicId, encounterKeyHash],
      );
      if (operation.rows.some((row) => row.id !== input.confirmationId)) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "此操作键已绑定其他患者确认；不能改变患者或确认回执。",
          false,
        );
      }
      const found = await transaction.query<ReceiptRow>(
        `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
                encounter_idempotency_key_hash, encounter_id,
                appointment_idempotency_key_hash, appointment_id, expires_at
         FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, input.confirmationId],
      );
      const row = found.rows[0];
      if (
        !row ||
        (isExpired(row, now) &&
          row.encounter_idempotency_key_hash !== encounterKeyHash)
      ) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_REQUIRED",
          "请先在当前患者候选上完成并保持有效的人工作确认。",
          false,
        );
      }

      if (
        row.actor_id !== input.actorId ||
        row.patient_id !== input.patientId
      ) {
        throw new AppError(
          403,
          "PATIENT_CONFIRMATION_FORBIDDEN",
          "当前患者确认不属于此用户、诊所范围或患者。",
          false,
        );
      }

      await this.requireConfirmationAudit(transaction, row);
      if (row.appointment_idempotency_key_hash) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_ALREADY_BOUND",
          "该患者确认已绑定到另一项预约请求。",
          false,
        );
      }

      if (
        row.encounter_idempotency_key_hash &&
        row.encounter_idempotency_key_hash !== encounterKeyHash
      ) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_ALREADY_BOUND",
          "该患者确认已绑定到另一项接诊请求。",
          false,
        );
      }

      if (!row.encounter_idempotency_key_hash) {
        await transaction.query(
          `UPDATE patient_confirmation_receipt
           SET encounter_idempotency_key_hash = $1
           WHERE tenant_id = $2 AND clinic_id = $3 AND id = $4
             AND encounter_idempotency_key_hash IS NULL`,
          [
            encounterKeyHash,
            input.context.tenantId,
            input.context.clinicId,
            input.confirmationId,
          ],
        );
      }
    });
  }

  async attachBoundEncounter(
    input: PatientConfirmationEncounterAttachInput,
  ): Promise<void> {
    const updated = await this.database.query<{ id: string }>(
      `UPDATE patient_confirmation_receipt
       SET encounter_id = $1
       WHERE tenant_id = $2
         AND clinic_id = $3
         AND id = $4
         AND actor_id = $5
         AND patient_id = $6
         AND encounter_idempotency_key_hash IS NOT NULL
         AND (encounter_id IS NULL OR encounter_id = $1)
       RETURNING id`,
      [
        input.encounterId,
        input.context.tenantId,
        input.context.clinicId,
        input.confirmationId,
        input.actorId,
        input.patientId,
      ],
    );
    if (updated.rows.length === 0) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }
  }

  async findBoundEncounter(
    input: PatientConfirmationBoundEncounterLookupInput,
  ): Promise<boolean> {
    const found = await this.database.query<{ id: string }>(
      `SELECT id
       FROM patient_confirmation_receipt
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND patient_id = $3
         AND encounter_id = $4`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.encounterId,
      ],
    );
    return found.rows.length > 0;
  }

  async bindToAppointment(
    input: PatientConfirmationAppointmentBindingInput,
  ): Promise<void> {
    const now = this.now();
    const appointmentKeyHash = hashKey(input.appointmentIdempotencyKey);

    await this.database.transaction(async (transaction) => {
      const found = await transaction.query<ReceiptRow>(
        `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
                encounter_idempotency_key_hash, encounter_id,
                appointment_idempotency_key_hash, appointment_id, expires_at
         FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, input.confirmationId],
      );
      const row = found.rows[0];
      if (!row || isExpired(row, now)) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_REQUIRED",
          "请先在当前患者候选上完成并保持有效的人工作确认。",
          false,
        );
      }
      if (
        row.actor_id !== input.actorId ||
        row.patient_id !== input.patientId
      ) {
        throw new AppError(
          403,
          "PATIENT_CONFIRMATION_FORBIDDEN",
          "当前患者确认不属于此用户、诊所范围或患者。",
          false,
        );
      }
      await this.requireConfirmationAudit(transaction, row);
      if (row.encounter_idempotency_key_hash) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_ALREADY_BOUND",
          "该患者确认已绑定到另一项接诊请求。",
          false,
        );
      }
      if (
        row.appointment_idempotency_key_hash &&
        row.appointment_idempotency_key_hash !== appointmentKeyHash
      ) {
        throw new AppError(
          409,
          "PATIENT_CONFIRMATION_ALREADY_BOUND",
          "该患者确认已绑定到另一项预约请求。",
          false,
        );
      }
      if (!row.appointment_idempotency_key_hash) {
        await transaction.query(
          `UPDATE patient_confirmation_receipt
           SET appointment_idempotency_key_hash = $1
           WHERE tenant_id = $2 AND clinic_id = $3 AND id = $4
             AND encounter_idempotency_key_hash IS NULL
             AND appointment_idempotency_key_hash IS NULL`,
          [
            appointmentKeyHash,
            input.context.tenantId,
            input.context.clinicId,
            input.confirmationId,
          ],
        );
      }
    });
  }

  async attachBoundAppointment(
    input: PatientConfirmationAppointmentAttachInput,
  ): Promise<void> {
    const updated = await this.database.query<{ id: string }>(
      `UPDATE patient_confirmation_receipt
       SET appointment_id = $1
       WHERE tenant_id = $2
         AND clinic_id = $3
         AND id = $4
         AND actor_id = $5
         AND patient_id = $6
         AND appointment_idempotency_key_hash IS NOT NULL
         AND (appointment_id IS NULL OR appointment_id = $1)
       RETURNING id`,
      [
        input.appointmentId,
        input.context.tenantId,
        input.context.clinicId,
        input.confirmationId,
        input.actorId,
        input.patientId,
      ],
    );
    if (updated.rows.length === 0) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }
  }
}
