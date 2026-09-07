import type { RequestContext } from "../domain/patient.js";
import type {
  BoundSafetyEvaluation,
  PrescriptionDeclineInput,
  PrescriptionDraft,
  PrescriptionDraftInput,
  PrescriptionLineInput,
  PrescriptionSignInput,
} from "../domain/prescription.js";

export interface FindPrescriptionDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
}

export interface SavePrescriptionDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  idempotencyKey: string;
  draft: PrescriptionDraftInput;
  correlationId: string;
}

export interface BindPrescriptionSafetyInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  expectedVersion?: number;
  boundSafety: BoundSafetyEvaluation;
  correlationId: string;
}

export interface SignPrescriptionDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  idempotencyKey: string;
  sign: PrescriptionSignInput;
  medicationRequestIds: string[];
  correlationId: string;
}

export interface DeclinePrescriptionDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  idempotencyKey: string;
  decline: PrescriptionDeclineInput;
  correlationId: string;
}

export interface PrescriptionDraftRepository {
  findDraft(
    input: FindPrescriptionDraftInput,
  ): Promise<PrescriptionDraft | undefined>;
  saveDraft(input: SavePrescriptionDraftInput): Promise<PrescriptionDraft>;
  bindSafety(input: BindPrescriptionSafetyInput): Promise<PrescriptionDraft>;
  signDraft(input: SignPrescriptionDraftInput): Promise<PrescriptionDraft>;
  declineDraft(
    input: DeclinePrescriptionDraftInput,
  ): Promise<PrescriptionDraft>;
}

export type { PrescriptionLineInput };
