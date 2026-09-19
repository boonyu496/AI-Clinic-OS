import type {
  MedicationCandidateApplyReceipt,
  MedicationCandidateApplyReceiptStatus,
} from "../domain/medication-candidate-apply.js";
import type { MedicationCandidateItem } from "../domain/medication-candidates.js";
import type { PrescriptionDraft } from "../domain/prescription.js";
import type { SavePrescriptionDraftInput } from "./prescription-draft-repository.js";

export const l4MedicationCandidateGeneratedEvent =
  "L4_MEDICATION_CANDIDATE_GENERATED" as const;

export const l4MedicationCandidateAppliedEvent =
  "L4_MEDICATION_CANDIDATE_APPLIED" as const;

export interface MedicationCandidateAuditInput {
  event: typeof l4MedicationCandidateGeneratedEvent;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  proposerId: string;
  proposerVersion: string;
  promptVersion: string;
  snapshotHash: string;
  inputHash: string;
  outputHash: string;
  candidateCount: number;
  abstentionCode: string | null;
  knowledgeDegraded: boolean;
}

export interface MedicationCandidateApplyAuditInput {
  event: typeof l4MedicationCandidateAppliedEvent;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  candidateId: string;
  idempotencyKey: string;
  payloadHash: string;
  draftVersion: number;
}

export interface MedicationCandidateAuditRepository {
  recordGeneration(input: MedicationCandidateAuditInput): Promise<void>;
  recordApply(input: MedicationCandidateApplyAuditInput): Promise<void>;
}

export interface MedicationCandidateRunRecord {
  runId: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  patientId: string;
  createdAt: string;
  candidates: MedicationCandidateItem[];
}

export interface MedicationCandidateRunRepository {
  save(run: MedicationCandidateRunRecord): Promise<void>;
  findCandidate(input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    candidateId: string;
  }): Promise<MedicationCandidateItem | undefined>;
}

export interface FindMedicationCandidateApplyReceiptInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
}

export interface MedicationCandidateApplyReceiptRepository {
  find(
    input: FindMedicationCandidateApplyReceiptInput,
  ): Promise<MedicationCandidateApplyReceipt | undefined>;
  recordSucceeded(input: {
    receipt: Omit<
      MedicationCandidateApplyReceipt,
      "status" | "draftVersion"
    > & {
      status?: "SUCCEEDED";
      draftVersion: number;
    };
  }): Promise<MedicationCandidateApplyReceipt>;
  recordUnknown(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    idempotencyKey: string;
    payloadHash: string;
    encounterId: string;
    patientId: string;
    candidateId: string;
    correlationId: string;
  }): Promise<void>;
}

export interface MedicationCandidateApplyCommitInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  encounterId: string;
  patientId: string;
  candidateId: string;
  correlationId: string;
  draftSave: SavePrescriptionDraftInput;
  applyAudit: MedicationCandidateApplyAuditInput;
}

export type MedicationCandidateApplyCommitResult =
  | {
      kind: "replay";
      receipt: MedicationCandidateApplyReceipt;
    }
  | {
      kind: "saved";
      draft: PrescriptionDraft;
      receipt: MedicationCandidateApplyReceipt;
    };

export interface MedicationCandidateApplyWriter {
  commitApply(
    input: MedicationCandidateApplyCommitInput,
  ): Promise<MedicationCandidateApplyCommitResult>;
}

export type { MedicationCandidateApplyReceiptStatus };
