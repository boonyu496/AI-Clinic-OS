import { describe, expect, it } from "vitest";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import { evaluateMedicationCandidateClinicalGate } from "./medication-candidate-clinical-gate.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";

function instruction(): StructuredDrugInstruction {
  return {
    id: INSTRUCTION_ID,
    releaseId: RELEASE_ID,
    tenantId: "ten-a",
    clinicId: "cli-a",
    drugCode: "drug-1",
    genericName: "假设通用名（单元测试）",
    sourceFileSha256: "a".repeat(64),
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
      clinicalScopes: {
        async getScope() {
          return {
            ok: true as const,
            scope: {
              knowledgeReleaseId: RELEASE_ID,
              instructionId: INSTRUCTION_ID,
              status: null,
              revision: 0,
              unbound: true,
              catalogKind: null,
              sourceId: null,
              versionId: null,
              contentSha256: null,
              mappingRevision: null,
              instructionStructuredContentSha256: null,
              reviewedBy: null,
              reviewedAt: null,
              indicationIcd10Codes: [],
              scopePayloadSha256: null,
              practitionerReference: null,
              actorId: null,
              decidedAt: null,
              effectiveForClinic: false,
              clinicalSuggestionsEnabled: false as const,
              ownershipScope: "CLINIC" as const,
              isPatientRecord: false as const,
              notice:
                "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
            },
            authoritySnapshot: null,
          };
        },
        async decide() {
          throw new Error("not used");
        },
      },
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
      instructionOriginMappings: {
        async getMapping() {
          return {
            ok: true as const,
            mapping: {
              knowledgeReleaseId: RELEASE_ID,
              instructionId: INSTRUCTION_ID,
              status: "BOUND" as const,
              revision: 1,
              unbound: false,
              catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
              sourceId: "ref-product-1",
              versionId: "ver-product-1",
              contentSha256: "a".repeat(64),
              practitionerReference: "PractitionerRole/d1",
              actorId: "doctor-1",
              decidedAt: "2026-10-21T12:00:00.000Z",
              currentlyEffective: true,
              platformGate: null,
              clinicalSuggestionsEnabled: false as const,
              ownershipScope: "CLINIC" as const,
              isPatientRecord: false as const,
              notice:
                "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
            },
          };
        },
        async decide() {
          throw new Error("not used");
        },
      },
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
});
