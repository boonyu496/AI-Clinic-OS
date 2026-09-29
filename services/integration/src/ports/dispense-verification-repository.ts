import type { RequestContext } from "../domain/patient.js";
import type { DispenseVerificationRecord } from "../domain/dispensing.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "./clinical-record-audit-repository.js";

export class DispenseAuditWriteError extends Error {
  constructor() {
    super("DISPENSE_AUDIT_FAILED");
  }
}

export class DispenseVerificationOutcomeUnknownError extends Error {
  constructor() {
    super("DISPENSE_VERIFICATION_OUTCOME_UNKNOWN");
  }
}

export interface FindDispenseVerificationInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
}

export interface FindDispenseVerificationByIdempotencyInput {
  context: RequestContext;
  idempotencyKey: string;
}

export interface SaveDispenseVerificationInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  idempotencyKey: string;
  record: Omit<DispenseVerificationRecord, "id">;
}

export interface UpdateDispenseVerificationStockInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  stockPostingStatus: DispenseVerificationRecord["stockPostingStatus"];
  stockMutated: boolean;
}

export interface DispenseVerificationRepository {
  findByEncounter(
    input: FindDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord | undefined>;
  findByIdempotencyKey(
    input: FindDispenseVerificationByIdempotencyInput,
  ): Promise<DispenseVerificationRecord | undefined>;
  save(
    input: SaveDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord>;
  saveWithAudit?(
    input: SaveDispenseVerificationInput,
    auditInput: ClinicalRecordAuditInput,
    audit: ClinicalRecordAuditRepository,
  ): Promise<DispenseVerificationRecord>;
  updateStockFlags?(
    input: UpdateDispenseVerificationStockInput,
  ): Promise<DispenseVerificationRecord>;
}
