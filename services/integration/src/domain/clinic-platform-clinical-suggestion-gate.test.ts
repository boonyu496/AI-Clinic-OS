import { describe, expect, it } from "vitest";
import { evaluateClinicPlatformClinicalSuggestionGate } from "./clinic-platform-clinical-suggestion-gate.js";
import {
  clinicalScopeInstructionStructuredContentSha256,
  hashClinicalScopeBindingPayload,
  type ClinicProductInstructionClinicalScopeRecord,
  type MedicationCandidateClinicalGateProof,
} from "./clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const SOURCE_ID = "ref-product-1";
const VERSION_ID = "ver-product-1";
const CONTENT_SHA = "a".repeat(64);
const NOW = "2026-10-21T12:00:00.000Z";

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
    sourceFileSha256: CONTENT_SHA,
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    indications: [{ text: "假设适应证", icd10Code: "J06.9" }],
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

function boundMapping(instr: StructuredDrugInstruction) {
  return {
    status: "BOUND" as const,
    revision: 1,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
    sourceId: SOURCE_ID,
    versionId: VERSION_ID,
    contentSha256: CONTENT_SHA,
    knowledgeReleaseId: instr.releaseId,
    instructionId: instr.id,
  };
}

function confirmedScope(
  instr: StructuredDrugInstruction,
  overrides: Partial<ClinicProductInstructionClinicalScopeRecord> = {},
): ClinicProductInstructionClinicalScopeRecord {
  const digest = clinicalScopeInstructionStructuredContentSha256(instr);
  const indicationIcd10Codes = ["J06.9"];
  const scopePayloadSha256 = hashClinicalScopeBindingPayload({
    tenantId: "ten-a",
    clinicId: "cli-a",
    knowledgeReleaseId: instr.releaseId,
    instructionId: instr.id,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: SOURCE_ID,
    versionId: VERSION_ID,
    contentSha256: CONTENT_SHA,
    mappingRevision: 1,
    instructionStructuredContentSha256: digest,
    reviewedBy: instr.reviewedBy!,
    reviewedAt: instr.reviewedAt!,
    indicationIcd10Codes,
  });
  return {
    tenantId: "ten-a",
    clinicId: "cli-a",
    knowledgeReleaseId: instr.releaseId,
    instructionId: instr.id,
    status: "CONFIRMED",
    revision: 1,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: SOURCE_ID,
    versionId: VERSION_ID,
    contentSha256: CONTENT_SHA,
    mappingRevision: 1,
    instructionStructuredContentSha256: digest,
    reviewedBy: instr.reviewedBy!,
    reviewedAt: instr.reviewedAt!,
    indicationIcd10Codes,
    scopePayloadSha256,
    practitionerReference: "PractitionerRole/d1",
    actorId: "doctor-1",
    decidedAt: NOW,
    correlationId: "corr-1",
    ...overrides,
  };
}

function passInput(
  overrides: {
    mapping?: ReturnType<typeof boundMapping> | null;
    adoptionEffectiveForClinic?: boolean;
    scope?: ClinicProductInstructionClinicalScopeRecord | null;
    instruction?: StructuredDrugInstruction;
    confirmedDiagnoses?: readonly { system: string; code: string }[];
    ageYears?: number;
    pinnedProof?: MedicationCandidateClinicalGateProof;
  } = {},
) {
  const instr = overrides.instruction ?? instruction();
  return {
    mapping:
      overrides.mapping === undefined ? boundMapping(instr) : overrides.mapping,
    adoptionEffectiveForClinic: overrides.adoptionEffectiveForClinic ?? true,
    scope:
      overrides.scope === undefined ? confirmedScope(instr) : overrides.scope,
    instruction: instr,
    confirmedDiagnoses: overrides.confirmedDiagnoses ?? [
      {
        system: "http://hl7.org/fhir/sid/icd-10",
        code: "J06.9",
      },
    ],
    ageYears: overrides.ageYears ?? 30,
    ...(overrides.pinnedProof ? { pinnedProof: overrides.pinnedProof } : {}),
  };
}

describe("evaluateClinicPlatformClinicalSuggestionGate", () => {
  it("passes with BOUND mapping, ADOPTED origin, CONFIRMED scope, adult age", () => {
    const result = evaluateClinicPlatformClinicalSuggestionGate(passInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proof.mappingRevision).toBe(1);
    expect(result.proof.indicationIcd10Codes).toEqual(["J06.9"]);
  });

  it("denies when mapping is missing", () => {
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(
        passInput({ mapping: null }),
      ),
    ).toMatchObject({
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED",
    });
  });

  it("denies when platform origin is not adopted for clinic", () => {
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(
        passInput({ adoptionEffectiveForClinic: false }),
      ),
    ).toMatchObject({
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ADOPTED",
    });
  });

  it("denies when clinical scope is missing", () => {
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(passInput({ scope: null })),
    ).toMatchObject({
      ok: false,
      code: "APPLICABILITY_NOT_ESTABLISHED",
    });
  });

  it("denies when scope indication codes are empty", () => {
    const instr = instruction();
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(
        passInput({
          instruction: instr,
          scope: confirmedScope(instr, { indicationIcd10Codes: [] }),
        }),
      ),
    ).toMatchObject({
      ok: false,
      code: "INDICATION_CODE_NOT_ESTABLISHED",
    });
  });

  it("denies when age is under 18", () => {
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(passInput({ ageYears: 17 })),
    ).toMatchObject({
      ok: false,
      code: "PEDIATRIC_DOSAGE_NOT_ESTABLISHED",
    });
  });

  it("denies when pinned proof mismatches after reconfirm", () => {
    const instr = instruction();
    const scope = confirmedScope(instr);
    const live = evaluateClinicPlatformClinicalSuggestionGate(
      passInput({ instruction: instr, scope }),
    );
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    const stalePinned: MedicationCandidateClinicalGateProof = {
      ...live.proof,
      scopeRevision: live.proof.scopeRevision + 1,
    };
    expect(
      evaluateClinicPlatformClinicalSuggestionGate(
        passInput({
          instruction: instr,
          scope,
          pinnedProof: stalePinned,
        }),
      ),
    ).toMatchObject({
      ok: false,
      code: "CLINICAL_GATE_PROOF_MISMATCH",
    });
  });
});
