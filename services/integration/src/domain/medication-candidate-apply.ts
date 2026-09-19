import { hashCanonicalJson } from "./canonical-json-hash.js";
import type { PrescriptionDraft } from "./prescription.js";

export const medicationCandidateApplyReceiptStatuses = [
  "SUCCEEDED",
  "OUTCOME_UNKNOWN",
] as const;

export type MedicationCandidateApplyReceiptStatus =
  (typeof medicationCandidateApplyReceiptStatuses)[number];

export interface MedicationCandidateApplyReceipt {
  tenantId: string;
  clinicId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  status: MedicationCandidateApplyReceiptStatus;
  encounterId: string;
  patientId: string;
  candidateId: string;
  draftVersion: number | null;
  draft: PrescriptionDraft | null;
  correlationId: string;
  createdAt: string;
}

export function medicationCandidateApplyPayloadHash(input: {
  encounterId: string;
  candidateId: string;
  expectedVersion: number;
}): string {
  return hashCanonicalJson({
    action: "L4_APPLY",
    encounterId: input.encounterId,
    candidateId: input.candidateId,
    expectedVersion: input.expectedVersion,
  });
}

export type MedicationCandidateApplyReceiptDecision =
  | { kind: "proceed" }
  | { kind: "replay"; receipt: MedicationCandidateApplyReceipt }
  | { kind: "conflict" }
  | { kind: "unknown"; receipt: MedicationCandidateApplyReceipt };

export function decideMedicationCandidateApplyReceipt(input: {
  existing: MedicationCandidateApplyReceipt | undefined;
  payloadHash: string;
}): MedicationCandidateApplyReceiptDecision {
  if (!input.existing) {
    return { kind: "proceed" };
  }
  if (input.existing.status === "OUTCOME_UNKNOWN") {
    return { kind: "unknown", receipt: input.existing };
  }
  if (input.existing.payloadHash !== input.payloadHash) {
    return { kind: "conflict" };
  }
  return { kind: "replay", receipt: input.existing };
}
