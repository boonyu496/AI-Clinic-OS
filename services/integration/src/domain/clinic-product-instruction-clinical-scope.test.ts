import { describe, expect, it } from "vitest";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";
import {
  applyClinicalScopeDecision,
  assertInstructionReviewSnapshotMatches,
  assertSelectedCodesSupportedByInstruction,
  clinicalGateProofsEqual,
  clinicalScopeInstructionStructuredContentSha256,
  normalizeScopeIndicationCodes,
  type MedicationCandidateClinicalGateProof,
  validateClinicalScopeDecisionInput,
} from "./clinic-product-instruction-clinical-scope.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-21T12:00:00.000Z");
const SHA = "a".repeat(64);

function instruction(
  overrides: Partial<StructuredDrugInstruction> = {},
): StructuredDrugInstruction {
  return {
    id: INSTRUCTION_ID,
    releaseId: RELEASE_ID,
    tenantId: "ten-a",
    clinicId: "cli-a",
    drugCode: "drug-1",
    genericName: "假设通用名（单元测试）",
    approvalNumber: "国药准字H00000001",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
    sourceFileSha256: SHA,
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    indications: [
      { text: "假设适应证", icd10Code: "j06.9" },
      { text: "备选", icd10Code: " J00 " },
    ],
    contraindications: [],
    adultDosage: {
      doseAmount: "1",
      doseUnit: "mg",
      route: "oral",
      frequency: "bid",
    },
    sourceName: "假设说明书",
    sourceUrl: "https://example.invalid/docs/product-v1",
    versionLabel: "aci0488-v1",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

describe("clinic-product-instruction-clinical-scope domain", () => {
  it("normalizes indication codes and rejects empty selection", () => {
    expect(
      normalizeScopeIndicationCodes([" j06.9 ", "J00", "j06.9", ""]),
    ).toEqual(["J00", "J06.9"]);
    expect(
      validateClinicalScopeDecisionInput({
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
        expectedMappingRevision: 1,
        expectedInstructionStructuredContentSha256: SHA,
        expectedReviewedBy: "independent-reviewer",
        expectedReviewedAt: "2026-09-01T00:00:00.000Z",
        indicationIcd10Codes: ["  ", ""],
      }),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
    });
    expect(
      assertSelectedCodesSupportedByInstruction({
        instruction: instruction({ indications: [{ text: "无码" }] }),
        indicationIcd10Codes: ["J06.9"],
      }),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_INDICATION_CODE_NOT_ESTABLISHED",
    });
  });

  it("rejects stale structured digest / review snapshot", () => {
    const live = instruction();
    const digest = clinicalScopeInstructionStructuredContentSha256(live);
    expect(
      assertInstructionReviewSnapshotMatches({
        instruction: live,
        expectedInstructionStructuredContentSha256: "f".repeat(64),
        expectedReviewedBy: live.reviewedBy!,
        expectedReviewedAt: live.reviewedAt!,
      }),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_STRUCTURED_CONTENT_STALE",
    });
    expect(
      assertInstructionReviewSnapshotMatches({
        instruction: live,
        expectedInstructionStructuredContentSha256: digest,
        expectedReviewedBy: "other-reviewer",
        expectedReviewedAt: live.reviewedAt!,
      }),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_REVIEW_SNAPSHOT_STALE",
    });
    expect(
      assertInstructionReviewSnapshotMatches({
        instruction: live,
        expectedInstructionStructuredContentSha256: digest,
        expectedReviewedBy: live.reviewedBy!,
        expectedReviewedAt: live.reviewedAt!,
      }),
    ).toBe(true);
  });

  it("apply CONFIRM/REVOKE CAS and clinical gate proof equality", () => {
    const live = instruction();
    const digest = clinicalScopeInstructionStructuredContentSha256(live);
    const confirmed = applyClinicalScopeDecision({
      current: null,
      decision: "CONFIRM",
      expectedRevision: 0,
      binding: {
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        mappingRevision: 1,
        instructionStructuredContentSha256: digest,
        reviewedBy: live.reviewedBy!,
        reviewedAt: live.reviewedAt!,
        indicationIcd10Codes: ["j06.9", "J00"],
      },
      practitionerReference: "PractitionerRole/d1",
      actorId: "doctor-1",
      decidedAt: NOW.toISOString(),
      correlationId: "c1",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      tenantId: "ten-a",
      clinicId: "cli-a",
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.next.status).toBe("CONFIRMED");
    expect(confirmed.next.revision).toBe(1);
    expect(confirmed.next.indicationIcd10Codes).toEqual(["J00", "J06.9"]);

    expect(
      applyClinicalScopeDecision({
        current: confirmed.next,
        decision: "CONFIRM",
        expectedRevision: 0,
        binding: {
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
          sourceId: "ref-product-1",
          versionId: "ver-product-1",
          contentSha256: SHA,
          mappingRevision: 1,
          instructionStructuredContentSha256: digest,
          reviewedBy: live.reviewedBy!,
          reviewedAt: live.reviewedAt!,
          indicationIcd10Codes: ["J06.9"],
        },
        practitionerReference: "PractitionerRole/d1",
        actorId: "doctor-1",
        decidedAt: NOW.toISOString(),
        correlationId: "c2",
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        tenantId: "ten-a",
        clinicId: "cli-a",
      }),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_CAS_CONFLICT",
    });

    const revoked = applyClinicalScopeDecision({
      current: confirmed.next,
      decision: "REVOKE",
      expectedRevision: 1,
      binding: null,
      practitionerReference: "PractitionerRole/d1",
      actorId: "doctor-1",
      decidedAt: NOW.toISOString(),
      correlationId: "c3",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      tenantId: "ten-a",
      clinicId: "cli-a",
    });
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.next.status).toBe("REVOKED");
    expect(revoked.next.revision).toBe(2);

    const proofA: MedicationCandidateClinicalGateProof = {
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
      mappingRevision: 1,
      scopeRevision: 1,
      instructionStructuredContentSha256: digest,
      reviewedBy: live.reviewedBy!,
      reviewedAt: live.reviewedAt!,
      indicationIcd10Codes: ["J00", "J06.9"],
      scopePayloadSha256: confirmed.next.scopePayloadSha256,
    };
    const proofB = { ...proofA };
    const proofC = { ...proofA, scopeRevision: 2 };
    expect(clinicalGateProofsEqual(proofA, proofB)).toBe(true);
    expect(clinicalGateProofsEqual(proofA, proofC)).toBe(false);
  });
});
