import type {
  ClinicMedicalProfileAuditInput,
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

export class ClinicMedicalProfileClinicMissingError extends Error {
  constructor(message = "target clinic is not in the platform registry") {
    super(message);
    this.name = "ClinicMedicalProfileClinicMissingError";
  }
}

export interface ClinicMedicalProfileRepository {
  find(
    scope: ClinicMedicalProfileScope,
  ): Promise<ClinicMedicalProfileRecord | null>;
  saveWithAudit(input: {
    record: ClinicMedicalProfileRecord;
    previousVersion: number | null;
    audit: ClinicMedicalProfileAuditInput;
    expectedVersion: number;
    clinicExists: boolean;
  }): Promise<ClinicMedicalProfileRecord>;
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
