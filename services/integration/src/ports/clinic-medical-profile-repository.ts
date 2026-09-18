import type {
  ClinicMedicalProfileAuditInput,
  ClinicMedicalProfileOperationReceipt,
  ClinicMedicalProfileRecord,
  ClinicMedicalProfileScope,
  ClinicMedicineType,
} from "../domain/clinic-medical-profile.js";

export class ClinicMedicalProfileConflictError extends Error {
  constructor(message = "clinic medical profile version conflict") {
    super(message);
    this.name = "ClinicMedicalProfileConflictError";
  }
}

export class ClinicMedicalProfileAuditWriteError extends Error {
  constructor(message = "clinic medical profile audit unavailable") {
    super(message);
    this.name = "ClinicMedicalProfileAuditWriteError";
  }
}

export class ClinicMedicalProfileOutcomeUnknownError extends Error {
  constructor(message = "clinic medical profile write outcome unknown") {
    super(message);
    this.name = "ClinicMedicalProfileOutcomeUnknownError";
  }
}

export class ClinicMedicalProfileClinicMissingError extends Error {
  constructor(message = "target clinic is not in the platform registry") {
    super(message);
    this.name = "ClinicMedicalProfileClinicMissingError";
  }
}

export class ClinicMedicalProfileIdempotencyConflictError extends Error {
  constructor(message = "clinic medical profile idempotency payload conflict") {
    super(message);
    this.name = "ClinicMedicalProfileIdempotencyConflictError";
  }
}

export interface ClinicMedicalProfileSaveInput {
  record: ClinicMedicalProfileRecord;
  previousVersion: number | null;
  audit: ClinicMedicalProfileAuditInput;
  expectedVersion: number;
  clinicExists: boolean;
  payloadHash: string;
}

export interface ClinicMedicalProfileRepository {
  find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null>;
  findReceipt(input: {
    scope: ClinicMedicalProfileScope;
    actorId: string;
    idempotencyKey: string;
  }): Promise<ClinicMedicalProfileOperationReceipt | null>;
  saveWithAudit(
    input: ClinicMedicalProfileSaveInput,
  ): Promise<ClinicMedicalProfileRecord>;
}

export interface UpsertClinicMedicalProfileInput {
  scope: ClinicMedicalProfileScope;
  medicineType: ClinicMedicineType;
  expectedVersion: number;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  now: string;
  clinicExists: boolean;
}
