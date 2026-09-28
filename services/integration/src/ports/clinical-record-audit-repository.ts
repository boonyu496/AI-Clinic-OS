export type ClinicalRecordAuditAction =
  | "VITAL_SIGN_CREATE"
  | "ALLERGY_CREATE"
  | "ALLERGY_READ"
  | "NOTE_CONFIRM"
  | "NOTE_CORRECTION"
  | "NOTE_OPERATION_READ"
  | "PRESCRIPTION_SIGN"
  | "PRESCRIPTION_DECLINE"
  | "PRESCRIPTION_PRINT_PREVIEW"
  | "PRESCRIPTION_PRINT"
  | "DISPENSE_VERIFY"
  | "DISPENSE_STOCK_POST"
  | "DISPENSE_STOCK_RETURN"
  | "DISPENSE_STOCK_CANCEL"
  | "DISPENSE_LABEL_PREVIEW"
  | "DISPENSE_LABEL_PRINT"
  | "DISPENSE_LEAFLET_VIEW";

export type ClinicalRecordAuditOutcome =
  "ATTEMPTED" | "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN";

export interface ClinicalRecordAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: ClinicalRecordAuditAction;
  outcome: ClinicalRecordAuditOutcome;
  patientId: string;
  encounterId?: string;
  resourceType?:
    | "Observation"
    | "AllergyIntolerance"
    | "EncounterNote"
    | "MedicationRequest"
    | "MedicationDispense";
  resourceId?: string;
  idempotencyKey?: string;
  /** HMAC 派生的幂等业务操作标识；同一操作重试共享，终态去重依赖它。 */
  operationId?: string;
  /** 终态为 FAILED/OUTCOME_UNKNOWN 时的稳定错误码；不得记录自由文本。 */
  failureCode?: string | undefined;
}

export interface ClinicalRecordAuditRepository {
  append(input: ClinicalRecordAuditInput): Promise<void>;
  /** Same-actor, same-scope, original-operation readback; absence never proves no write. */
  findNoteOperationOutcome?(input: {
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
  }>;
}
