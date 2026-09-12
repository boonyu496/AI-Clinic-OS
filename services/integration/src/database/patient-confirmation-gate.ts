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

  async issue(
    input: PatientConfirmationIssueInput,
  ): Promise<PatientConfirmationReceipt> {
    const now = this.now();
    const issueHash = issueKeyHash(input);

    return this.database.transaction(async (transaction) => {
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
      if (row && !isExpired(row, now)) {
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
