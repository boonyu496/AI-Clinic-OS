import { describe, expect, it } from "vitest";
import {
  applyWesternInstructionBindingToCandidate,
  bindWesternDrugCandidateToReviewedInstruction,
} from "./medication-candidate-instruction-binding.js";
import {
  buildMedicationInstructionEvidence,
  medicationInstructionStructuredContentSha256,
  type ProposedMedicationCandidate,
} from "../domain/medication-candidates.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";

const SOURCE_FILE_SHA = "f1".repeat(32);

function reviewedInstruction(
  overrides: Partial<StructuredDrugInstruction> = {},
): StructuredDrugInstruction {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    releaseId: "22222222-2222-4222-8222-222222222222",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    drugCode: "AMOXICILLIN",
    genericName: "阿莫西林胶囊",
    indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
    contraindications: [{ text: "青霉素过敏" }],
    adultDosage: {
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral",
      frequency: "tid",
      minDurationDays: 5,
    },
    sourceName: "fixture-assumed-reviewed-instruction",
    sourceFileSha256: SOURCE_FILE_SHA,
    sourceUrl: "https://fixture.example.test/assumed-reviewed",
    reviewedBy: "unit-fixture-independent-reviewer",
    reviewedAt: "2026-09-19T01:00:00.000Z",
    versionLabel: "2024V1",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

function candidateFor(
  instruction: StructuredDrugInstruction,
  evidenceOverrides: Partial<
    ReturnType<typeof buildMedicationInstructionEvidence>
  > = {},
): ProposedMedicationCandidate {
  return {
    candidateId: `l4:instruction:${instruction.id}`,
    kind: "WESTERN_DRUG",
    code: instruction.drugCode,
    displayName: instruction.genericName,
    evidence: [
      {
        ...buildMedicationInstructionEvidence(instruction),
        ...evidenceOverrides,
      },
    ],
  };
}

describe("medication-candidate-instruction-binding", () => {
  it("binds the exact reviewed instruction identified by evidence, not another version of the same code", () => {
    const v1 = reviewedInstruction({ versionLabel: "2024V1" });
    const v2 = reviewedInstruction({
      id: "33333333-3333-4333-8333-333333333333",
      releaseId: "44444444-4444-4444-8444-444444444444",
      versionLabel: "2025V2",
      adultDosage: {
        doseAmount: "250",
        doseUnit: "mg",
        route: "oral",
        frequency: "bid",
        minDurationDays: 3,
      },
      sourceFileSha256: "a2".repeat(32),
    });
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: candidateFor(v1),
      reviewedInstructions: [v2, v1],
    });
    expect(binding.status).toBe("CONFIRMED");
    if (binding.status !== "CONFIRMED") return;
    expect(binding.instruction.id).toBe(v1.id);
    expect(binding.instruction.versionLabel).toBe("2024V1");
    expect(binding.catalogBoundUsage.doseAmount).toBe("500");
    expect(binding.evidence.sourceFileSha256).toBe(SOURCE_FILE_SHA);
    expect(binding.evidence.contentSha256).toBe(
      medicationInstructionStructuredContentSha256(v1),
    );
    expect(binding.evidence.contentSha256).not.toBe(SOURCE_FILE_SHA);
    expect(binding.evidence.reviewedBy).toBe(
      "unit-fixture-independent-reviewer",
    );
  });

  it("does not confirm when evidence is missing (no latest-by-code fallback)", () => {
    const instruction = reviewedInstruction();
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: {
        candidateId: "l4:amox",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        evidence: [],
      },
      reviewedInstructions: [instruction],
    });
    expect(binding).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "NO_INSTRUCTION_EVIDENCE",
    });
  });

  it("rejects wrong tenant, clinic, code, or version scope", () => {
    const instruction = reviewedInstruction();
    const base = candidateFor(instruction);
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-b",
        clinicId: "clinic-a",
        candidate: base,
        reviewedInstructions: [instruction],
      }).status,
    ).toBe("NOT_ESTABLISHED");
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-b",
        candidate: base,
        reviewedInstructions: [instruction],
      }).status,
    ).toBe("NOT_ESTABLISHED");
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate: { ...base, code: "OTHER" },
        reviewedInstructions: [instruction],
      }).status,
    ).toBe("NOT_ESTABLISHED");
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate: candidateFor(instruction, { version: "OTHER-V" }),
        reviewedInstructions: [instruction],
      }).status,
    ).toBe("NOT_ESTABLISHED");
  });

  it("rejects ambiguous evidence pointing at two instruction ids for the same code", () => {
    const v1 = reviewedInstruction();
    const v2 = reviewedInstruction({
      id: "33333333-3333-4333-8333-333333333333",
      releaseId: "44444444-4444-4444-8444-444444444444",
      versionLabel: "2025V2",
      sourceFileSha256: "a2".repeat(32),
    });
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: {
        candidateId: "l4:amox",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        evidence: [
          buildMedicationInstructionEvidence(v1),
          buildMedicationInstructionEvidence(v2),
        ],
      },
      reviewedInstructions: [v1, v2],
    });
    expect(binding).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "AMBIGUOUS_INSTRUCTION_EVIDENCE",
    });
  });

  it("rejects missing or mismatched original sourceFileSha256", () => {
    const withHash = reviewedInstruction();
    const missingHash = reviewedInstruction({ sourceFileSha256: null });
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate: candidateFor(missingHash, {
          sourceFileSha256: null,
          contentSha256:
            medicationInstructionStructuredContentSha256(missingHash),
        }),
        reviewedInstructions: [missingHash],
      }),
    ).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "SOURCE_FILE_HASH_MISSING",
    });
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate: candidateFor(withHash, {
          sourceFileSha256: "deadbeef".repeat(8),
        }),
        reviewedInstructions: [withHash],
      }),
    ).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "SOURCE_FILE_HASH_MISMATCH",
    });
  });

  it("F01: same id/release/version/raw hash with structured dose drift cannot silently rebind", () => {
    const original = reviewedInstruction();
    const candidate = candidateFor(original);
    const mutated = reviewedInstruction({
      adultDosage: {
        ...original.adultDosage,
        doseAmount: "900",
      },
    });
    expect(mutated.id).toBe(original.id);
    expect(mutated.releaseId).toBe(original.releaseId);
    expect(mutated.versionLabel).toBe(original.versionLabel);
    expect(mutated.sourceFileSha256).toBe(original.sourceFileSha256);
    expect(medicationInstructionStructuredContentSha256(mutated)).not.toBe(
      candidate.evidence[0]!.contentSha256,
    );
    expect(
      bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate,
        reviewedInstructions: [mutated],
      }),
    ).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "STRUCTURED_CONTENT_HASH_MISMATCH",
    });
  });

  it.each(["0".repeat(64), "not-a-hash"] as const)(
    "F01: supplied structured content digest must match authoritative snapshot (%s)",
    (contentSha256) => {
      const instruction = reviewedInstruction();
      const binding = bindWesternDrugCandidateToReviewedInstruction({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        candidate: candidateFor(instruction, { contentSha256 }),
        reviewedInstructions: [instruction],
      });
      expect(binding.status).toBe("NOT_ESTABLISHED");
      if (binding.status !== "NOT_ESTABLISHED") return;
      expect(
        binding.reason === "STRUCTURED_CONTENT_HASH_INVALID" ||
          binding.reason === "STRUCTURED_CONTENT_HASH_MISMATCH",
      ).toBe(true);
    },
  );

  it("F02: duplicate anchors with contradictory raw source hashes fail closed", () => {
    const instruction = reviewedInstruction();
    const base = buildMedicationInstructionEvidence(instruction);
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: {
        candidateId: "l4:amox",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        evidence: [base, { ...base, sourceFileSha256: "b".repeat(64) }],
      },
      reviewedInstructions: [instruction],
    });
    expect(binding).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "SOURCE_FILE_HASH_MISMATCH",
    });
  });

  it("F02: duplicate anchors with contradictory structured digests fail closed", () => {
    const instruction = reviewedInstruction();
    const base = buildMedicationInstructionEvidence(instruction);
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: {
        candidateId: "l4:amox",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        evidence: [base, { ...base, contentSha256: "b".repeat(64) }],
      },
      reviewedInstructions: [instruction],
    });
    expect(binding).toEqual({
      status: "NOT_ESTABLISHED",
      reason: "STRUCTURED_CONTENT_HASH_MISMATCH",
    });
  });

  it("positive: byte-consistent duplicate instruction evidence remains compatible", () => {
    const instruction = reviewedInstruction();
    const base = buildMedicationInstructionEvidence(instruction);
    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: {
        candidateId: "l4:amox",
        kind: "WESTERN_DRUG",
        code: "AMOXICILLIN",
        displayName: "阿莫西林",
        evidence: [base, { ...base }],
      },
      reviewedInstructions: [instruction],
    });
    expect(binding.status).toBe("CONFIRMED");
    if (binding.status !== "CONFIRMED") return;
    expect(binding.evidence.contentSha256).toBe(
      medicationInstructionStructuredContentSha256(instruction),
    );
    expect(binding.evidence.sourceFileSha256).toBe(SOURCE_FILE_SHA);
  });

  it("marks applied candidate NOT_ESTABLISHED when binding fails and CONFIRMED when it succeeds", () => {
    const instruction = reviewedInstruction();
    const failed = applyWesternInstructionBindingToCandidate(
      candidateFor(instruction),
      { status: "NOT_ESTABLISHED", reason: "SOURCE_FILE_HASH_MISSING" },
    );
    expect(failed.instructionStatus).toBe("NOT_ESTABLISHED");
    expect(failed.catalogBoundUsage).toBeUndefined();

    const binding = bindWesternDrugCandidateToReviewedInstruction({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      candidate: candidateFor(instruction),
      reviewedInstructions: [instruction],
    });
    const confirmed = applyWesternInstructionBindingToCandidate(
      candidateFor(instruction),
      binding,
    );
    expect(confirmed.instructionStatus).toBe("CONFIRMED");
    expect(confirmed.catalogBoundUsage?.doseAmount).toBe("500");
    expect(confirmed.catalogBoundUsage?.durationDays).toBe("5");
  });
});
