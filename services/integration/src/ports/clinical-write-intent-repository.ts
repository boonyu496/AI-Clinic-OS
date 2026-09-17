import type { RequestContext } from "../domain/patient.js";

export type ClinicalWriteOperation =
  | "VITAL_SIGN_RECORD"
  | "VITAL_SIGN_CORRECT"
  | "ALLERGY_RECORD_UNCONFIRMED"
  | "ALLERGY_VERIFY"
  | "ALLERGY_REFUTE"
  | "ALLERGY_CONFIRM_NKA"
  | "ALLERGY_CORRECT"
  | "CONDITION_CONFIRM"
  | "CONDITION_VOID"
  | "ENCOUNTER_COMPLETE";

export type ClinicalWriteEvent =
  | "VITAL_SIGN_RECORDED"
  | "VITAL_SIGN_CORRECTED"
  | "ALLERGY_RECORDED_UNCONFIRMED"
  | "ALLERGY_VERIFIED"
  | "ALLERGY_REFUTED"
  | "ALLERGY_NKA_CONFIRMED"
  | "ALLERGY_CORRECTED"
  | "CONDITION_CONFIRMED"
  | "CONDITION_VOIDED"
  | "ENCOUNTER_COMPLETED"
  | "CLINICAL_WRITE_RECONCILED";

export interface BeginClinicalWriteInput {
  context: RequestContext;
  operation: ClinicalWriteOperation;
  patientId: string;
  encounterId?: string | undefined;
  actorId: string;
  actorRole: string;
  correlationId: string;
  idempotencyKey: string;
  payloadHash: string;
  previousVersion?: string | undefined;
  previousResourceHash?: string | undefined;
  reasonCode?: string | undefined;
  reasonTextHash?: string | undefined;
}

export interface ClinicalWriteIntent {
  id: string;
  idempotencyReference: string;
  isReplay: boolean;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN";
  resourceType?:
    | "Observation"
    | "AllergyIntolerance"
    | "Condition"
    | "Encounter"
    | undefined;
  resourceId?: string | undefined;
  resourceVersion?: string | undefined;
  errorCode?: string | undefined;
}

export interface ClinicalWriteRecoveryCandidate {
  intentId: string;
  context: RequestContext;
  operation: ClinicalWriteOperation;
  patientId: string;
  encounterId?: string | undefined;
  idempotencyReference: string;
}

export interface ClinicalWriteSuccessInput {
  intentId: string;
  eventType: ClinicalWriteEvent;
  resourceType:
    "Observation" | "AllergyIntolerance" | "Condition" | "Encounter";
  resourceId: string;
  resourceVersion: string;
  correlationId: string;
  previousVersion?: string | undefined;
  previousResourceHash?: string | undefined;
  reasonCode?: string | undefined;
  reasonTextHash?: string | undefined;
}

export interface ClinicalWriteFailureInput {
  intentId: string;
  errorCode: string;
  correlationId: string;
}

export interface ClinicalWriteIntentRepository {
  begin(input: BeginClinicalWriteInput): Promise<ClinicalWriteIntent>;
  recordSuccess(input: ClinicalWriteSuccessInput): Promise<void>;
  recordFailure(input: ClinicalWriteFailureInput): Promise<void>;
  markOutcomeUnknown(input: ClinicalWriteFailureInput): Promise<void>;
  listOutstanding(limit: number): Promise<ClinicalWriteRecoveryCandidate[]>;
}
