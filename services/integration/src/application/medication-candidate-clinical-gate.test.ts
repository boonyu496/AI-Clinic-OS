import { describe, expect, it } from "vitest";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import {
  clinicalScopeInstructionStructuredContentSha256,
  hashClinicalScopeBindingPayload,
  normalizeScopeIndicationCodes,
  type MedicationCandidateClinicalGateProof,
} from "../domain/clinic-product-instruction-clinical-scope.js";
import { evaluateMedicationCandidateClinicalGate } from "./medication-candidate-clinical-gate.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const SOURCE_ID = "ref-product-1";
const VERSION_ID = "ver-product-1";
const CONTENT_SHA = "a".repeat(64);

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
    versionLabel: "aci0488-v1",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

function passingStore(input?: {
  currentlyEffective?: boolean;
  effectiveForClinic?: boolean;
  authorityReviewStatus?: "APPROVED" | "REJECTED";
  scopeRevision?: number;
  mappingRevision?: number;
}): ClinicPlatformSourceAdoptionStore {
  const live = instruction();
  const digest = clinicalScopeInstructionStructuredContentSha256(live);
  const codes = normalizeScopeIndicationCodes(["J06.9"]);
  const mappingRevision = input?.mappingRevision ?? 1;
  const scopeRevision = input?.scopeRevision ?? 1;
  const payload = hashClinicalScopeBindingPayload({
    tenantId: "ten-a",
    clinicId: "cli-a",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: SOURCE_ID,
    versionId: VERSION_ID,
    contentSha256: CONTENT_SHA,
    mappingRevision,
    instructionStructuredContentSha256: digest,
    reviewedBy: live.reviewedBy!,
    reviewedAt: live.reviewedAt!,
    indicationIcd10Codes: codes,
  });
  const currentlyEffective = input?.currentlyEffective ?? true;
  const effectiveForClinic = input?.effectiveForClinic ?? true;
  const authorityReviewStatus = input?.authorityReviewStatus ?? "APPROVED";

  return {
    instructionOriginMappings: {
      async getMapping() {
        return {
          ok: true as const,
          mapping: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: "BOUND" as const,
            revision: mappingRevision,
            unbound: false,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: SOURCE_ID,
            versionId: VERSION_ID,
            contentSha256: CONTENT_SHA,
            practitionerReference: "PractitionerRole/d1",
            actorId: "doctor-1",
            decidedAt: "2026-10-21T12:00:00.000Z",
            currentlyEffective,
            platformGate: null,
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice: "说明书来源映射不是纳入",
          },
        };
      },
      async decide() {
        throw new Error("not used");
      },
    },
    clinicalScopes: {
      async getScope() {
        return {
          ok: true as const,
          scope: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: "CONFIRMED" as const,
            revision: scopeRevision,
            unbound: false,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: SOURCE_ID,
            versionId: VERSION_ID,
            contentSha256: CONTENT_SHA,
            mappingRevision,
            instructionStructuredContentSha256: digest,
            reviewedBy: live.reviewedBy!,
            reviewedAt: live.reviewedAt!,
            indicationIcd10Codes: codes,
            scopePayloadSha256: payload,
            practitionerReference: "PractitionerRole/d1",
            actorId: "doctor-1",
            decidedAt: "2026-10-21T12:00:00.000Z",
            effectiveForClinic,
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice: "说明书临床适用范围不是纳入",
          },
          authoritySnapshot: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            reviewStatus: authorityReviewStatus,
            reviewedBy: live.reviewedBy!,
            reviewedAt: live.reviewedAt!,
            instructionStructuredContentSha256: digest,
            supportedIndicationIcd10Codes: codes,
            genericName: live.genericName,
            manufacturer: null,
            strength: null,
            dosageForm: null,
            versionLabel: live.versionLabel,
            sourceFileSha256: CONTENT_SHA,
            mappingStatus: "BOUND" as const,
            mappingRevision,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: SOURCE_ID,
            versionId: VERSION_ID,
            contentSha256: CONTENT_SHA,
            adoptionEffectiveForClinic: true,
          },
        };
      },
      async decide() {
        throw new Error("not used");
      },
    },
    async listAdoptions() {
      return {
        ok: true as const,
        adoptions: [
          {
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: SOURCE_ID,
            versionId: VERSION_ID,
            contentSha256: CONTENT_SHA,
            status: "ADOPTED" as const,
            revision: 1,
            applicability: "unit",
            decisionNote: null,
            practitionerReference: "PractitionerRole/d1",
            actorId: "doctor-1",
            decidedAt: "2026-10-21T12:00:00.000Z",
            effectiveForClinic: true,
            clinicalSuggestionsEnabled: false as const,
            platformGate: {
              currentlyEligible: true,
              ready: true,
              catalogState: "ready" as const,
              abstentionCode: null,
              abstentionMessage: null,
              reason: null,
            },
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
          },
        ],
      };
    },
    async decide() {
      throw new Error("not used");
    },
    async listProductInstructionVersions() {
      return { ok: true as const, versions: [] };
    },
  };
}

const baseInput = {
  tenantId: "ten-a",
  clinicId: "cli-a",
  actorId: "doctor-1",
  correlationId: "corr-app-gate",
  instruction: instruction(),
  confirmedDiagnoses: [
    { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
  ],
  ageYears: 30,
};

describe("evaluateMedicationCandidateClinicalGate", () => {
  it("denies when instruction origin mapping port is unconfigured", async () => {
    const adoptionStore = {
      clinicalScopes: passingStore().clinicalScopes,
      async listAdoptions() {
        return { ok: true as const, adoptions: [] };
      },
      async decide() {
        throw new Error("not used");
      },
      async listProductInstructionVersions() {
        return { ok: true as const, versions: [] };
      },
    } as ClinicPlatformSourceAdoptionStore;

    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore,
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
    });
  });

  it("denies when clinical scope port is unconfigured", async () => {
    const adoptionStore = {
      instructionOriginMappings: passingStore().instructionOriginMappings,
      async listAdoptions() {
        return { ok: true as const, adoptions: [] };
      },
      async decide() {
        throw new Error("not used");
      },
      async listProductInstructionVersions() {
        return { ok: true as const, versions: [] };
      },
    } as ClinicPlatformSourceAdoptionStore;

    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore,
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_STORE_UNCONFIGURED",
    });
  });

  it("denies when mapping.currentlyEffective is false", async () => {
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore({ currentlyEffective: false }),
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_EFFECTIVE",
    });
  });

  it("denies when scope.effectiveForClinic is false", async () => {
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore({ effectiveForClinic: false }),
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "APPLICABILITY_NOT_ESTABLISHED",
    });
  });

  it("denies when fresh authority review is rejected while caller instruction stays APPROVED", async () => {
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore({ authorityReviewStatus: "REJECTED" }),
        instruction: instruction({ reviewStatus: "APPROVED" }),
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_AUTHORITY_UNESTABLISHED",
    });
  });

  it("denies stale caller instruction that disagrees with fresh authority digest", async () => {
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore(),
        instruction: instruction({
          adultDosage: {
            doseAmount: "999",
            doseUnit: "mg",
            route: "oral",
            frequency: "bid",
          },
        }),
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "CLINICAL_SCOPE_INSTRUCTION_STALE",
    });
  });

  it("denies pinned generation proof after scope reconfirm revises binding", async () => {
    const pass = await evaluateMedicationCandidateClinicalGate({
      ...baseInput,
      adoptionStore: passingStore({ scopeRevision: 1, mappingRevision: 1 }),
    });
    expect(pass.ok).toBe(true);
    if (!pass.ok) return;
    const oldProof: MedicationCandidateClinicalGateProof = pass.proof;
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore({ scopeRevision: 2, mappingRevision: 2 }),
        pinnedProof: oldProof,
      }),
    ).resolves.toMatchObject({
      ok: false,
      code: "CLINICAL_GATE_PROOF_MISMATCH",
    });
  });

  it("passes with explicit synthetic fresh authority snapshot", async () => {
    await expect(
      evaluateMedicationCandidateClinicalGate({
        ...baseInput,
        adoptionStore: passingStore(),
      }),
    ).resolves.toMatchObject({ ok: true });
  });
});
