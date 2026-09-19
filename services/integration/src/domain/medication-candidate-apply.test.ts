import { describe, expect, it } from "vitest";
import {
  decideMedicationCandidateApplyReceipt,
  medicationCandidateApplyPayloadHash,
  type MedicationCandidateApplyReceipt,
} from "./medication-candidate-apply.js";

function receipt(
  overrides: Partial<MedicationCandidateApplyReceipt> = {},
): MedicationCandidateApplyReceipt {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    actorId: "doctor-1",
    idempotencyKey: "l4-apply-ok",
    payloadHash: medicationCandidateApplyPayloadHash({
      encounterId: "encounter-7",
      candidateId: "l4:para",
      expectedVersion: 0,
    }),
    status: "SUCCEEDED",
    encounterId: "encounter-7",
    patientId: "patient-7",
    candidateId: "l4:para",
    draftVersion: 1,
    draft: null,
    correlationId: "corr-1",
    createdAt: "2026-09-19T00:00:00.000Z",
    ...overrides,
  };
}

describe("medication candidate apply receipts", () => {
  it("binds payload hash to encounter, candidate, and expectedVersion", () => {
    const first = medicationCandidateApplyPayloadHash({
      encounterId: "encounter-7",
      candidateId: "l4:para",
      expectedVersion: 0,
    });
    const differentVersion = medicationCandidateApplyPayloadHash({
      encounterId: "encounter-7",
      candidateId: "l4:para",
      expectedVersion: 1,
    });
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toBe(differentVersion);
  });

  it("replays the same key and payload", () => {
    const existing = receipt();
    expect(
      decideMedicationCandidateApplyReceipt({
        existing,
        payloadHash: existing.payloadHash,
      }),
    ).toEqual({ kind: "replay", receipt: existing });
  });

  it("conflicts when the same key carries a different payload", () => {
    expect(
      decideMedicationCandidateApplyReceipt({
        existing: receipt(),
        payloadHash: medicationCandidateApplyPayloadHash({
          encounterId: "encounter-7",
          candidateId: "l4:other",
          expectedVersion: 0,
        }),
      }),
    ).toEqual({ kind: "conflict" });
  });

  it("keeps OUTCOME_UNKNOWN instead of treating it as success or rollback", () => {
    const existing = receipt({ status: "OUTCOME_UNKNOWN", draft: null });
    expect(
      decideMedicationCandidateApplyReceipt({
        existing,
        payloadHash: existing.payloadHash,
      }),
    ).toEqual({ kind: "unknown", receipt: existing });
  });
});
