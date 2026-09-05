import type { RequestContext } from "../domain/patient.js";

export type ClinicalWriteOperation =
  | "VITAL_SIGN_RECORD"
  | "ALLERGY_RECORD_UNCONFIRMED"
  | "ALLERGY_VERIFY"
  | "ALLERGY_REFUTE"
  | "ALLERGY_CONFIRM_NKA";

export type ClinicalWriteEvent =
  | "VITAL_SIGN_RECORDED"
  | "ALLERGY_RECORDED_UNCONFIRMED"
  | "ALLERGY_VERIFIED"
  | "ALLERGY_REFUTED"
  | "ALLERGY_NKA_CONFIRMED"
  | "CLINICAL_WRITE_RECONCILED";

export interface BeginClinicalWriteInput {
  context: RequestContext;
  operation: ClinicalWriteOperation;
  patientId: string;
  encounterId?: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  idempotencyKey: string;
  payloadHash: string;
}

export interface ClinicalWriteIntent {
  id: string;
  idempotencyReference: string;
  isReplay: boolean;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "OUTCOME_UNKNOWN";
  resourceType?: "Observation" | "AllergyIntolerance";
  resourceId?: string;
  resourceVersion?: string;
  errorCode?: string;
}

export interface ClinicalWriteRecoveryCandidate {
  intentId: string;
  context: RequestContext;
  operation: ClinicalWriteOperation;
  patientId: string;
  idempotencyReference: string;
}

export interface ClinicalWriteSuccessInput {
  intentId: string;
  eventType: ClinicalWriteEvent;
  resourceType: "Observation" | "AllergyIntolerance";
  resourceId: string;
  resourceVersion: string;
  correlationId: string;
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
