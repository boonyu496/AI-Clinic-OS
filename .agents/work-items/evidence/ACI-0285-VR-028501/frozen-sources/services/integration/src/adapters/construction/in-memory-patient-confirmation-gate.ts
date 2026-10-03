import type {
  PatientConfirmationAppointmentAttachInput,
  PatientConfirmationAppointmentBindingInput,
  PatientConfirmationBoundEncounterLookupInput,
  PatientConfirmationEncounterAttachInput,
  PatientConfirmationEncounterBindingInput,
  PatientConfirmationIssueInput,
  PatientConfirmationReceipt,
} from "../../domain/patient-confirmation.js";
import { AppError } from "../../errors.js";
import type { PatientConfirmationGate } from "../../ports/patient-confirmation-gate.js";

const RECEIPT_TTL_MS = 5 * 60 * 1000;

type Scope = `${string}:${string}`;

interface StoredConfirmation {
  id: string;
  scope: Scope;
  actorId: string;
  patientId: string;
  expiresAt: string;
  encounterIdempotencyKey?: string;
  encounterId?: string;
  appointmentIdempotencyKey?: string;
  appointmentId?: string;
}

function scopeOf(input: {
  context: { tenantId: string; clinicId: string };
}): Scope {
  return `${input.context.tenantId}:${input.context.clinicId}`;
}

function issueKey(input: PatientConfirmationIssueInput): string {
  return `${scopeOf(input)}:${input.actorId}:${input.patientId}:${input.idempotencyKey}`;
}

function asReceipt(record: StoredConfirmation): PatientConfirmationReceipt {
  return {
    id: record.id,
    patientId: record.patientId,
    expiresAt: record.expiresAt,
  };
}

function isExpired(record: StoredConfirmation): boolean {
  return Date.parse(record.expiresAt) <= Date.now();
}

/**
 * Development/test helper only. Production HTTP must use
 * PostgresPatientConfirmationGate. Restarting the process invalidates every
 * in-memory receipt, which is intentional fail-closed behavior for tests.
 */
export class InMemoryPatientConfirmationGate implements PatientConfirmationGate {
  private readonly records = new Map<string, StoredConfirmation>();
  private readonly confirmationByIssueKey = new Map<string, string>();

  async issue(
    input: PatientConfirmationIssueInput,
  ): Promise<PatientConfirmationReceipt> {
    const key = issueKey(input);
    const existingId = this.confirmationByIssueKey.get(key);
    if (existingId) {
      const existing = this.records.get(existingId);
      if (existing && !isExpired(existing)) return asReceipt(existing);
      this.confirmationByIssueKey.delete(key);
      if (existing) this.records.delete(existing.id);
    }

    const record: StoredConfirmation = {
      id: input.confirmationId,
      scope: scopeOf(input),
      actorId: input.actorId,
      patientId: input.patientId,
      expiresAt: new Date(Date.now() + RECEIPT_TTL_MS).toISOString(),
    };
    this.records.set(record.id, record);
    this.confirmationByIssueKey.set(key, record.id);
    return asReceipt(record);
  }

  async bindToEncounter(
    input: PatientConfirmationEncounterBindingInput,
  ): Promise<void> {
    const record = this.records.get(input.confirmationId);
    if (!record || isExpired(record)) {
      if (record) this.records.delete(record.id);
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }

    if (record.appointmentIdempotencyKey) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项预约请求。",
        false,
      );
    }

    if (
      record.scope !== scopeOf(input) ||
      record.actorId !== input.actorId ||
      record.patientId !== input.patientId
    ) {
      throw new AppError(
        403,
        "PATIENT_CONFIRMATION_FORBIDDEN",
        "当前患者确认不属于此用户、诊所范围或患者。",
        false,
      );
    }

    if (
      record.encounterIdempotencyKey &&
      record.encounterIdempotencyKey !== input.encounterIdempotencyKey
    ) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项接诊请求。",
        false,
      );
    }

    record.encounterIdempotencyKey = input.encounterIdempotencyKey;
  }

  async attachBoundEncounter(
    input: PatientConfirmationEncounterAttachInput,
  ): Promise<void> {
    const record = this.records.get(input.confirmationId);
    if (!record || isExpired(record) || !record.encounterIdempotencyKey) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }

    if (
      record.scope !== scopeOf(input) ||
      record.actorId !== input.actorId ||
      record.patientId !== input.patientId
    ) {
      throw new AppError(
        403,
        "PATIENT_CONFIRMATION_FORBIDDEN",
        "当前患者确认不属于此用户、诊所范围或患者。",
        false,
      );
    }

    if (record.encounterId && record.encounterId !== input.encounterId) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项接诊请求。",
        false,
      );
    }

    record.encounterId = input.encounterId;
  }

  async findBoundEncounter(
    input: PatientConfirmationBoundEncounterLookupInput,
  ): Promise<boolean> {
    for (const record of this.records.values()) {
      if (
        record.scope === scopeOf(input) &&
        record.patientId === input.patientId &&
        record.encounterId === input.encounterId
      ) {
        return true;
      }
    }
    return false;
  }

  async bindToAppointment(
    input: PatientConfirmationAppointmentBindingInput,
  ): Promise<void> {
    const record = this.records.get(input.confirmationId);
    if (!record || isExpired(record)) {
      if (record) this.records.delete(record.id);
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }
    if (
      record.scope !== scopeOf(input) ||
      record.actorId !== input.actorId ||
      record.patientId !== input.patientId
    ) {
      throw new AppError(
        403,
        "PATIENT_CONFIRMATION_FORBIDDEN",
        "当前患者确认不属于此用户、诊所范围或患者。",
        false,
      );
    }
    if (record.encounterIdempotencyKey) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项接诊请求。",
        false,
      );
    }
    if (
      record.appointmentIdempotencyKey &&
      record.appointmentIdempotencyKey !== input.appointmentIdempotencyKey
    ) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项预约请求。",
        false,
      );
    }
    record.appointmentIdempotencyKey = input.appointmentIdempotencyKey;
  }

  async attachBoundAppointment(
    input: PatientConfirmationAppointmentAttachInput,
  ): Promise<void> {
    const record = this.records.get(input.confirmationId);
    if (!record || isExpired(record) || !record.appointmentIdempotencyKey) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_REQUIRED",
        "请先在当前患者候选上完成并保持有效的人工作确认。",
        false,
      );
    }
    if (
      record.scope !== scopeOf(input) ||
      record.actorId !== input.actorId ||
      record.patientId !== input.patientId
    ) {
      throw new AppError(
        403,
        "PATIENT_CONFIRMATION_FORBIDDEN",
        "当前患者确认不属于此用户、诊所范围或患者。",
        false,
      );
    }
    if (record.appointmentId && record.appointmentId !== input.appointmentId) {
      throw new AppError(
        409,
        "PATIENT_CONFIRMATION_ALREADY_BOUND",
        "该患者确认已绑定到另一项预约请求。",
        false,
      );
    }
    record.appointmentId = input.appointmentId;
  }
}
