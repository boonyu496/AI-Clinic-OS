import { saveReviewedInstructionTestFixture } from "../testing/reviewed-instruction-test-fixture.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryClinicMedicalProfileRepository } from "../adapters/construction/in-memory-clinic-medical-profile-repository.js";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { InMemoryMedicationCandidateAuditRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-audit-repository.js";
import {
  InMemoryMedicationCandidateApplyReceiptRepository,
  InMemoryMedicationCandidateApplyWriter,
} from "../adapters/medication-candidates/in-memory-medication-candidate-apply-receipt-repository.js";
import { InMemoryMedicationCandidateRunRepository } from "../adapters/medication-candidates/in-memory-medication-candidate-run-repository.js";
import { KnowledgeBasedMedicationCandidateProposer } from "../adapters/medication-candidates/knowledge-based-medication-candidate-proposer.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { AllergyDto } from "../domain/clinical-records.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { KnowledgeSourceKind } from "../domain/knowledge-source-catalog.js";
import type { KnowledgeHerbRecord } from "../domain/knowledge-tcm-ingestion.js";
import type { WesternKnowledgeLicenseKind } from "../domain/knowledge-western-ingestion.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import {
  buildMedicationInstructionEvidence,
  medicationInstructionStructuredContentSha256,
  recomputeMedicationCandidateOutputHash,
  type MedicationCandidateResult,
  type ProposedMedicationCandidate,
} from "../domain/medication-candidates.js";
import {
  clinicalScopeInstructionStructuredContentSha256,
  hashClinicalScopeBindingPayload,
  normalizeScopeIndicationCodes,
} from "../domain/clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import { prescriptionUiCopy } from "../domain/prescription.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { MedicationCandidateProposer } from "../ports/medication-candidate-proposer.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "l4-cand-1",
};
const CATALOG_ID = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";
/** Assumed reviewed fixture metadata only; not a real licensed source claim. */
const ASSUMED_INSTRUCTION_SOURCE_FILE_SHA = "f1".repeat(32);
const PLATFORM_PRODUCT_SOURCE_ID = "ref-product-fixture";
const PLATFORM_PRODUCT_VERSION_ID = "ver-product-fixture";
const PLATFORM_PRODUCT_CONTENT_SHA = "ab".repeat(32);

function assumedReviewedInstructionFields<
  T extends {
    id: string;
    releaseId: string;
    drugCode: string;
    genericName: string;
    versionLabel: string;
    sourceName: string;
    indications: StructuredDrugInstruction["indications"];
    contraindications: StructuredDrugInstruction["contraindications"];
    adultDosage: StructuredDrugInstruction["adultDosage"];
  },
>(
  instruction: T,
): T & {
  sourceFileSha256: string;
  sourceUrl: string;
  reviewedBy: string;
  reviewedAt: string;
} {
  return {
    ...instruction,
    sourceFileSha256: ASSUMED_INSTRUCTION_SOURCE_FILE_SHA,
    sourceUrl: "https://fixture.example.test/assumed-reviewed",
    reviewedBy: "unit-fixture-independent-reviewer",
    reviewedAt: "2026-09-19T01:00:00.000Z",
  };
}

function assumedInstructionEvidence(
  instruction: Parameters<typeof assumedReviewedInstructionFields>[0],
) {
  const withSource = assumedReviewedInstructionFields(instruction);
  return buildMedicationInstructionEvidence({
    ...withSource,
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    reviewStatus: "APPROVED",
  });
}

/**
 * Typed fake adoption store: BOUND mapping + ADOPTED product + CONFIRMED scope
 * matching the fixture instruction so western generate/apply can pass C2 gate.
 */
function passingClinicPlatformAdoptionStoreForInstruction(
  fixture: Parameters<typeof assumedReviewedInstructionFields>[0],
): ClinicPlatformSourceAdoptionStore {
  const withSource = assumedReviewedInstructionFields(fixture);
  const full: StructuredDrugInstruction = {
    ...withSource,
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    reviewStatus: "APPROVED",
  };
  const digest = clinicalScopeInstructionStructuredContentSha256(full);
  const indicationIcd10Codes = normalizeScopeIndicationCodes(
    full.indications
      .map((item) => item.icd10Code)
      .filter(
        (code): code is string =>
          typeof code === "string" && code.trim().length > 0,
      ),
  );
  const scopePayloadSha256 = hashClinicalScopeBindingPayload({
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    knowledgeReleaseId: full.releaseId,
    instructionId: full.id,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: PLATFORM_PRODUCT_SOURCE_ID,
    versionId: PLATFORM_PRODUCT_VERSION_ID,
    contentSha256: PLATFORM_PRODUCT_CONTENT_SHA,
    mappingRevision: 1,
    instructionStructuredContentSha256: digest,
    reviewedBy: full.reviewedBy!,
    reviewedAt: full.reviewedAt!,
    indicationIcd10Codes,
  });
  const decidedAt = "2026-10-21T12:00:00.000Z";

  const instructionOriginMappings = {
    async getMapping() {
      return {
        ok: true as const,
        mapping: {
          knowledgeReleaseId: full.releaseId,
          instructionId: full.id,
          status: "BOUND" as const,
          revision: 1,
          unbound: false,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
          sourceId: PLATFORM_PRODUCT_SOURCE_ID,
          versionId: PLATFORM_PRODUCT_VERSION_ID,
          contentSha256: PLATFORM_PRODUCT_CONTENT_SHA,
          practitionerReference: "PractitionerRole/doctor-1",
          actorId: "doctor-1",
          decidedAt,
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
      throw new Error("not used in medication candidate route tests");
    },
  };

  const clinicalScopes = {
    async getScope() {
      return {
        ok: true as const,
        scope: {
          knowledgeReleaseId: full.releaseId,
          instructionId: full.id,
          status: "CONFIRMED" as const,
          revision: 1,
          unbound: false,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
          sourceId: PLATFORM_PRODUCT_SOURCE_ID,
          versionId: PLATFORM_PRODUCT_VERSION_ID,
          contentSha256: PLATFORM_PRODUCT_CONTENT_SHA,
          mappingRevision: 1,
          instructionStructuredContentSha256: digest,
          reviewedBy: full.reviewedBy!,
          reviewedAt: full.reviewedAt!,
          indicationIcd10Codes,
          scopePayloadSha256,
          practitionerReference: "PractitionerRole/doctor-1",
          actorId: "doctor-1",
          decidedAt,
          effectiveForClinic: true,
          clinicalSuggestionsEnabled: false as const,
          ownershipScope: "CLINIC" as const,
          isPatientRecord: false as const,
          notice:
            "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
        },
        authoritySnapshot: {
          knowledgeReleaseId: full.releaseId,
          instructionId: full.id,
          reviewStatus: "APPROVED" as const,
          reviewedBy: full.reviewedBy!,
          reviewedAt: full.reviewedAt!,
          instructionStructuredContentSha256: digest,
          supportedIndicationIcd10Codes: indicationIcd10Codes,
          genericName: full.genericName,
          manufacturer: full.manufacturer ?? null,
          strength: full.strength ?? null,
          dosageForm: full.dosageForm ?? null,
          versionLabel: full.versionLabel,
          sourceFileSha256: full.sourceFileSha256 ?? null,
          mappingStatus: "BOUND" as const,
          mappingRevision: 1,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
          sourceId: PLATFORM_PRODUCT_SOURCE_ID,
          versionId: PLATFORM_PRODUCT_VERSION_ID,
          contentSha256: PLATFORM_PRODUCT_CONTENT_SHA,
          adoptionEffectiveForClinic: true,
        },
      };
    },
    async decide() {
      throw new Error("not used in medication candidate route tests");
    },
  };

  return {
    instructionOriginMappings,
    clinicalScopes,
    async listAdoptions() {
      return {
        ok: true as const,
        adoptions: [
          {
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: PLATFORM_PRODUCT_SOURCE_ID,
            versionId: PLATFORM_PRODUCT_VERSION_ID,
            contentSha256: PLATFORM_PRODUCT_CONTENT_SHA,
            status: "ADOPTED" as const,
            revision: 1,
            applicability: "unit fixture",
            decisionNote: null,
            practitionerReference: "PractitionerRole/doctor-1",
            actorId: "doctor-1",
            decidedAt,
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
      throw new Error("not used in medication candidate route tests");
    },
    async listProductInstructionVersions() {
      return { ok: true as const, versions: [] };
    },
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principalFor(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
): PrincipalResolver {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id: `${role.toLowerCase()}-1`,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : role === "NURSE"
            ? [{ type: "REGISTERED_NURSE", ...scope, active: true }]
            : [],
    }),
  };
}

function condition(): ConditionDto {
  return {
    id: "cond-1",
    version: "1",
    encounterId: "encounter-7",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [
      {
        system: "http://snomed.info/sct",
        code: "54150009",
        display: "上呼吸道感染",
      },
      {
        system: "http://hl7.org/fhir/sid/icd-10",
        code: "J06.9",
        display: "急性上呼吸道感染",
      },
    ],
  };
}

function penicillinAllergy(): AllergyDto {
  return {
    id: "allergy-1",
    version: "1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "PENICILLIN" }],
    recordedDate: "2026-09-17T00:00:00.000Z",
    recorderReference: "PractitionerRole/role-1",
    noKnownAllergy: false,
  };
}

function gateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-7",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        birthDate: "1990-01-15",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    }),
    syncFormalMedicationRequest: vi.fn(),
  };
}

function records(
  overrides: Partial<ClinicalRecordGateway> = {},
): ClinicalRecordGateway {
  return {
    assertPatientScope: vi.fn().mockResolvedValue(undefined),
    assertEncounterScope: vi.fn().mockResolvedValue({ patientId: "patient-7" }),
    assertCareRelationship: vi.fn().mockResolvedValue(undefined),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn(),
    correctVitalSign: vi.fn(),
    listAllergies: vi.fn().mockResolvedValue([]),
    listConditions: vi.fn().mockResolvedValue([condition()]),
    listMedicationRequests: vi.fn().mockResolvedValue([]),
    listSafetyObservations: vi.fn().mockResolvedValue([]),
    createCondition: vi.fn(),
    readAllergy: vi.fn(),
    createAllergy: vi.fn(),
    verifyAllergy: vi.fn(),
    correctAllergy: vi.fn(),
    findVitalSignByIdempotencyReference: vi.fn(),
    findConditionByIdempotencyReference: vi.fn(),
    findAllergyByIdempotencyReference: vi.fn(),
    ...overrides,
  };
}

function catalogItem(): DrugCatalogItem {
  return {
    id: CATALOG_ID,
    name: "阿莫西林胶囊",
    genericName: "阿莫西林",
    clinicalCode: "AMOXICILLIN",
    baseStockUnit: "capsule",
    status: "ACTIVE",
    sourceSystem: "LOCAL_MVP",
    createdAt: "2026-09-17T00:00:00.000Z",
    updatedAt: "2026-09-17T00:00:00.000Z",
    doseProfile: {
      strengthAmount: "500",
      strengthUnit: "mg",
      dispensingUnit: "capsule",
    },
  };
}

function drugCatalogReader(item = catalogItem()): DrugCatalogReader {
  return {
    search: vi.fn().mockResolvedValue([item]),
    findById: vi.fn().mockResolvedValue(item),
  };
}

function safetyProvider(): SafetyRulePackProvider {
  const pack = createClinicP0CoreRulePack();
  return { getActivePack: vi.fn().mockResolvedValue(pack) };
}

function proposerOf(
  items: ProposedMedicationCandidate[],
): MedicationCandidateProposer {
  return {
    id: "test-proposer",
    version: "test-proposer",
    liveLlm: false,
    propose: vi.fn().mockResolvedValue(items),
  };
}

function trustedEmptyDrafts(): PrescriptionDraftRepository {
  return {
    findDraft: vi.fn().mockResolvedValue(undefined),
    saveDraft: vi.fn(),
    bindSafety: vi.fn(),
    signDraft: vi.fn(),
    declineDraft: vi.fn(),
  };
}

async function seedPublishedWesternIdentities(
  catalog: InMemoryKnowledgeReferenceCatalogRepository,
  codes: readonly string[],
  input: { releaseId: string; contentSha256: string },
): Promise<void> {
  await catalog.saveStagedRelease({
    release: {
      id: input.releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      datasetId: `clinic.western.${input.releaseId.slice(0, 8)}`,
      sourceKind: "INTERNAL",
      title: "已发布西药身份",
      publisher: "本诊所",
      versionLabel: "x1-v1",
      licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: input.contentSha256,
      rowCount: codes.length,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      importedBy: "doctor-1",
      importedAt: "2026-09-19T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-19T00:00:00.000Z",
      isPatientRecord: false,
    },
    drugs: codes.map((code, index) => ({
      id: `ffffffff-${input.releaseId.slice(9, 13)}-4fff-8fff-${String(index + 1).padStart(12, "0")}`,
      releaseId: input.releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      drugType: "WESTERN" as const,
      genericName: code,
      pinyin: null,
      aliases: null,
      approvalNumber: null,
      atcCode: null,
      nedlCode: code,
      dosageForm: "片剂",
      strength: null,
      manufacturer: null,
      dataSource: "NEDL_SYNTHETIC" as const,
      reviewStatus: "APPROVED" as const,
      isPatientRecord: false as const,
    })),
    audit: {
      id: `eeeeeeee-${input.releaseId.slice(9, 13)}-4eee-8eee-eeeeeeeeeeee`,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
      releaseId: input.releaseId,
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-west-id",
      datasetId: `clinic.western.${input.releaseId.slice(0, 8)}`,
      contentSha256: input.contentSha256,
      rowCount: codes.length,
      failureCode: null,
      recordedAt: "2026-09-19T00:00:00.000Z",
    },
  });
}

async function appWith(overrides: Parameters<typeof buildApp>[0] = {}) {
  const audit =
    overrides.medicationCandidateAuditRepository ??
    new InMemoryMedicationCandidateAuditRepository();
  const receipts =
    overrides.medicationCandidateApplyReceiptRepository ??
    new InMemoryMedicationCandidateApplyReceiptRepository();
  const runs =
    overrides.medicationCandidateRunRepository ??
    new InMemoryMedicationCandidateRunRepository();
  const drafts = Object.hasOwn(overrides, "prescriptionDraftRepository")
    ? overrides.prescriptionDraftRepository
    : trustedEmptyDrafts();
  const writer =
    overrides.medicationCandidateApplyWriter ??
    (drafts
      ? new InMemoryMedicationCandidateApplyWriter({
          receipts,
          drafts,
          audit,
        })
      : undefined);
  const app = buildApp({
    principalResolver: principalFor("DOCTOR"),
    clinicalGateway: gateway(),
    clinicalRecordGateway: records(),
    safetyRulePackProvider: safetyProvider(),
    knowledgeReferenceCatalogRepository:
      new InMemoryKnowledgeReferenceCatalogRepository(),
    medicationCandidateProposer:
      new KnowledgeBasedMedicationCandidateProposer(),
    drugCatalogReader: drugCatalogReader(),
    ...overrides,
    medicationCandidateAuditRepository: audit,
    medicationCandidateRunRepository: runs,
    medicationCandidateApplyReceiptRepository: receipts,
    ...(writer ? { medicationCandidateApplyWriter: writer } : {}),
    ...(drafts ? { prescriptionDraftRepository: drafts } : {}),
  });
  apps.push(app);
  return app;
}

describe("medication candidate API", () => {
  it.each([false, true])(
    "abstains through the real proposer when an approved instruction has no usable retrieval (identity present: %s)",
    async (identityPresent) => {
      const repository = new InMemoryKnowledgeReferenceCatalogRepository();
      const releaseId = "11223344-2222-4222-8222-112233445566";
      await repository.saveStagedRelease({
        release: {
          id: releaseId,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          datasetId: "official-instruction-without-matching-retrieval",
          sourceKind: "OFFICIAL",
          title: "官方说明书",
          publisher: "官方",
          versionLabel: "v1",
          licenseKind: "OFFICIAL_PUBLIC_NOTICE",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "a".repeat(64),
          rowCount: identityPresent ? 1 : 0,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "importer-1",
          importedAt: "2026-09-18T00:00:00.000Z",
          reviewedBy: null,
          reviewedAt: null,
          isPatientRecord: false,
        },
        drugs: identityPresent
          ? [
              {
                id: "22334455-3333-4333-8333-223344556677",
                releaseId,
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                drugType: "WESTERN",
                genericName: "无关药品",
                pinyin: null,
                aliases: null,
                approvalNumber: null,
                atcCode: null,
                nedlCode: "UNRELATED",
                dosageForm: "片剂",
                strength: null,
                manufacturer: null,
                dataSource: "NEDL_2026",
                reviewStatus: "APPROVED",
                isPatientRecord: false,
              },
            ]
          : [],
        audit: {
          id: "33445566-4444-4444-8444-334455667788",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId,
          actorId: "doctor-1",
          actorRole: "DOCTOR",
          correlationId: "corr-official-instruction",
          datasetId: "official-instruction-without-matching-retrieval",
          contentSha256: "a".repeat(64),
          rowCount: identityPresent ? 1 : 0,
          failureCode: null,
          recordedAt: "2026-09-18T01:00:00.000Z",
        },
      });
      await saveReviewedInstructionTestFixture(repository, {
        releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        instructions: [
          {
            id: "44556677-5555-4555-8555-445566778899",
            releaseId,
            tenantId: "tenant-a",
            clinicId: "clinic-a",
            drugCode: "AMOXICILLIN",
            genericName: "阿莫西林",
            indications: [{ text: "急性上呼吸道感染", icd10Code: "J06.9" }],
            contraindications: [],
            adultDosage: {
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
            },
            sourceName: "官方说明书",
            versionLabel: "v1",
            reviewStatus: "APPROVED",
          },
        ],
      });
      const proposer = new KnowledgeBasedMedicationCandidateProposer();
      const propose = vi.spyOn(proposer, "propose");
      const app = await appWith({
        knowledgeReferenceCatalogRepository: repository,
        medicationCandidateProposer: proposer,
      });
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/medication-candidates",
        headers,
      });
      expect(response.statusCode).toBe(200);
      expect(propose).toHaveBeenCalledOnce();
      expect(propose.mock.calls[0]?.[0].evidence.state).toBe(
        identityPresent ? "insufficient" : "empty",
      );
      expect(propose.mock.calls[0]?.[0].reviewedInstructions).toHaveLength(1);
      expect(response.json().data.candidates).toEqual([]);
      expect(response.json().data.abstention.code).toBe(
        "INSUFFICIENT_EVIDENCE",
      );
    },
  );

  it("abstains without a confirmed diagnosis on the current encounter", async () => {
    const audit = new InMemoryMedicationCandidateAuditRepository();
    const app = await appWith({
      clinicalRecordGateway: records({
        listConditions: vi.fn().mockResolvedValue([]),
      }),
      medicationCandidateAuditRepository: audit,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.abstention.code).toBe("NO_CONFIRMED_DIAGNOSIS");
    expect(response.json().data.candidates).toEqual([]);
    expect(audit.records[0]?.event).toBe("L4_MEDICATION_CANDIDATE_GENERATED");
  });

  it("denies a nurse", async () => {
    const app = await appWith({
      principalResolver: principalFor("NURSE"),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe(
      "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
    );
  });

  it("evaluates mixed western and TCM proposal alternatives separately", async () => {
    const app = await appWith({
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:west",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          evidence: [],
        },
        {
          candidateId: "l4:tcm",
          kind: "TCM_HERB",
          code: "gancao",
          displayName: "甘草",
          evidence: [],
        },
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json().data as {
      abstention: { code: string } | null;
      candidates: Array<{
        kind: string;
        selectable: boolean;
        safety: {
          l4SafetyPassed: boolean;
          findings: Array<{ code: string }>;
        };
      }>;
    };
    expect(body.abstention).toBeNull();
    expect(body.candidates).toHaveLength(2);
    expect(body.candidates.map((item) => item.kind)).toEqual([
      "WESTERN_DRUG",
      "TCM_HERB",
    ]);
    expect(
      body.candidates.every(
        (item) =>
          !item.safety.findings.some(
            (finding) => finding.code === "CROSS_FORMULARY_UNAVAILABLE",
          ),
      ),
    ).toBe(true);
    expect(body.candidates[1]?.safety.l4SafetyPassed).toBe(false);
  });

  it("keeps TCM engine PASS from becoming an L4 safety pass", async () => {
    const app = await appWith({
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:gancao",
          kind: "TCM_HERB",
          code: "gancao",
          displayName: "甘草",
          herbAmountG: "6",
          herbProcessing: "RAW",
          herbProcessingSourceVersion: "clinic.p0.tcm-core.processing-v1",
          evidence: [],
        },
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.candidates[0].safety.l4SafetyPassed).toBe(
      false,
    );
    expect(response.json().data.candidates[0].safety.l4Overall).not.toBe(
      "PASS",
    );
    expect(
      response.json().data.candidates[0].safety.rulePackProductionPinned,
    ).toBe(false);
    expect(response.json().data.candidates[0].draftOnly).toBe(true);
    expect(response.json().data.candidates[0].formalState).toBe("blocked");
  });

  it("does not allow applying a BLOCKED candidate and never signs", async () => {
    const runs = new InMemoryMedicationCandidateRunRepository();
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const app = await appWith({
      clinicalRecordGateway: records({
        listAllergies: vi.fn().mockResolvedValue([penicillinAllergy()]),
      }),
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [],
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        },
      ]),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(false);
    expect(generated.json().data.candidates[0].safety.l4Overall).toBe(
      "BLOCKED",
    );

    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:amox/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-1" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.signDraft).not.toHaveBeenCalled();
  });

  it("rejects a stored selectable+BLOCKED contradiction without writing a draft", async () => {
    const runs = new InMemoryMedicationCandidateRunRepository();
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    await runs.save({
      runId: "run-contradiction",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "encounter-7",
      patientId: "patient-7",
      createdAt: "2026-09-17T00:00:00.000Z",
      candidates: [
        {
          candidateId: "l4:contradiction",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [],
          safety: {
            engineVersion: "1",
            rulePackId: "p0",
            rulePackVersion: "1",
            rulePackContentHash: "a".repeat(64),
            rulePackProductionPinned: false,
            engineOverall: "BLOCKED",
            l4Overall: "BLOCKED",
            l4SafetyPassed: false,
            findings: [],
          },
          selectable: true,
          draftOnly: true,
          formalState: "blocked",
          isL4: true,
          assistanceOnly: true,
        },
      ],
    });
    const app = await appWith({
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
    });
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:contradiction/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-contradiction" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.signDraft).not.toHaveBeenCalled();
  });

  it("writes a non-blocked western candidate into the prescription draft only", async () => {
    const runs = new InMemoryMedicationCandidateRunRepository();
    const saved = {
      id: "rx-1",
      encounterId: "encounter-7",
      patientId: "patient-7",
      status: "DRAFT_AI_GENERATED",
      version: 1,
      authorId: "doctor-1",
      lines: [],
      provenance: {
        sourceType: "AI_GENERATED",
        authorId: "doctor-1",
        contentHash: "a".repeat(64),
        updatedAt: "2026-09-17T00:00:00.000Z",
      },
      uiCopy: prescriptionUiCopy,
      signGate: {
        allowed: false,
        code: "SAFETY_EVALUATION_MISSING_OR_STALE",
        message: "必须先对当前草稿版本完成安全检查。",
      },
      updatedAt: "2026-09-17T00:00:00.000Z",
    };
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn().mockResolvedValue(saved),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const applyOkInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热、轻中度疼痛", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...applyOkInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });

    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(applyOkInstruction),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(applyOkInstruction)],
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
          },
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(true);
    const generatedBody = generated.json().data as MedicationCandidateResult;
    expect(generatedBody.candidates[0]?.clinicalGateProof).toBeDefined();
    const { outputHash: _dropPass, ...passWithoutHash } = generatedBody;
    void _dropPass;
    expect(generatedBody.outputHash).toBe(hashCanonicalJson(passWithoutHash));
    expect(generatedBody.outputHash).toBe(
      recomputeMedicationCandidateOutputHash(generatedBody).outputHash,
    );
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-ok" },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.signed).toBe(false);
    expect(applied.json().data.draftOnly).toBe(true);
    expect(drafts.saveDraft).toHaveBeenCalledTimes(1);
    expect(drafts.signDraft).not.toHaveBeenCalled();
    expect(
      vi.mocked(drafts.saveDraft).mock.calls[0]?.[0].draft.sourceType,
    ).toBe("AI_GENERATED");
  });

  it("denies western selectable when clinicPlatformSourceAdoptionStore is missing", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const missingStoreInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热、轻中度疼痛", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...missingStoreInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-no-store",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(missingStoreInstruction)],
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
          },
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const deniedBody = generated.json().data as MedicationCandidateResult;
    const candidate = deniedBody.candidates[0];
    expect(candidate.selectable).toBe(false);
    expect(candidate.clinicalGateProof).toBeUndefined();
    expect(candidate.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CLINICAL_GATE",
          outcome: "ABSTAIN",
          code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
        }),
      ]),
    );
    const { outputHash: _dropDeny, ...denyWithoutHash } = deniedBody;
    void _dropDeny;
    expect(deniedBody.outputHash).toBe(hashCanonicalJson(denyWithoutHash));
  });

  it("rejects apply when stored western candidate lacks clinicalGateProof", async () => {
    const runs = new InMemoryMedicationCandidateRunRepository();
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555599";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "d".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666699",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-proof-missing",
        datasetId: "instruction-set",
        contentSha256: "d".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const proofMissingInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777799",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...proofMissingInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    await runs.save({
      runId: "missing-proof-run",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "encounter-7",
      patientId: "patient-7",
      createdAt: "2026-09-18T00:00:00.000Z",
      candidates: [
        {
          candidateId: "l4:para-no-proof",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(proofMissingInstruction)],
          safety: {
            engineVersion: "1",
            rulePackId: "p0",
            rulePackVersion: "1",
            rulePackContentHash: "a".repeat(64),
            rulePackProductionPinned: true,
            engineOverall: "PASS",
            l4Overall: "PASS",
            l4SafetyPassed: true,
            findings: [],
          },
          instructionStatus: "CONFIRMED",
          selectable: true,
          draftOnly: true,
          formalState: "blocked",
          isL4: true,
          assistanceOnly: true,
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(
          proofMissingInstruction,
        ),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para-no-proof/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-no-proof" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("CLINICAL_GATE_PROOF_MISSING");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("degrades when knowledge retrieval is unconfigured and does not block the route contract", async () => {
    const app = await appWith({
      knowledgeReferenceCatalogRepository: undefined,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.knowledgeDegraded).toBe(true);
    expect(response.json().data.abstention.code).toBe("KNOWLEDGE_UNAVAILABLE");
  });

  it("fail-closes generation when L4 audit cannot be written", async () => {
    const app = await appWith({
      medicationCandidateAuditRepository: {
        recordGeneration: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "L4_MEDICATION_CANDIDATE_AUDIT_FAILED",
    );
  });

  it("does not wire the optional live LLM proposer from the app entry", () => {
    const appSource = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../app.ts"),
      "utf8",
    );
    expect(appSource).not.toContain(
      "openai-compatible-medication-candidate-proposer",
    );
  });

  it("rejects WESTERN_DRUG generation and forged apply for TCM-only clinics", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.records.set("tenant-a:clinic-a", {
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      medicineType: "TCM",
      version: 1,
      lastIdempotencyKey: "seed-tcm",
      lastCorrelationId: "corr-tcm",
      createdAt: "2026-09-18T00:00:00.000Z",
      updatedAt: "2026-09-18T00:00:00.000Z",
      updatedBy: "platform-admin-1",
    });
    const runs = new InMemoryMedicationCandidateRunRepository();
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    await runs.save({
      runId: "forged-western",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "encounter-7",
      patientId: "patient-7",
      createdAt: "2026-09-18T00:00:00.000Z",
      candidates: [
        {
          candidateId: "l4:forged-west",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [],
          safety: {
            engineVersion: "1",
            rulePackId: "p0",
            rulePackVersion: "1",
            rulePackContentHash: "a".repeat(64),
            rulePackProductionPinned: true,
            engineOverall: "PASS",
            l4Overall: "CAUTION",
            l4SafetyPassed: false,
            findings: [],
          },
          selectable: true,
          draftOnly: true,
          formalState: "blocked",
          isL4: true,
          assistanceOnly: true,
        },
      ],
    });
    const app = await appWith({
      clinicMedicalProfileRepository: repository,
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-tcm",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [],
        },
      ]),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates).toEqual([]);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:forged-west/apply",
      headers: { ...headers, "idempotency-key": "l4-tcm-west-apply" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("RX_MODE_NOT_ENABLED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("blocks and marks candidate unselectable when active medication causes drug interaction under clinic.p0.core, rejecting apply", async () => {
    const runs = new InMemoryMedicationCandidateRunRepository();
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedPublishedWesternIdentities(catalog, ["WARFARIN", "IBUPROFEN"], {
      releaseId: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      contentSha256: "11".repeat(32),
    });
    const ibuItem = {
      ...catalogItem(),
      id: "ibu-cat-1",
      clinicalCode: "IBUPROFEN",
      name: "布洛芬缓释胶囊",
      genericName: "布洛芬",
    };
    const app = await appWith({
      medicationCandidateRunRepository: runs,
      prescriptionDraftRepository: drafts,
      knowledgeReferenceCatalogRepository: catalog,
      drugCatalogReader: {
        search: vi.fn().mockResolvedValue([ibuItem]),
        findById: vi.fn().mockResolvedValue(ibuItem),
      },
      safetyRulePackProvider: safetyProvider(),
      clinicalRecordGateway: records({
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-warfarin",
            patientId: "patient-7",
            status: "active",
            intent: "order",
            drugCode: "WARFARIN",
            drugDisplayName: "华法林钠片",
            authoredOn: "2026-09-01T00:00:00.000Z",
          },
        ]),
      }),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:cand-ibu",
          kind: "WESTERN_DRUG",
          code: "IBUPROFEN",
          displayName: "布洛芬缓释胶囊",
          catalogItemId: "ibu-cat-1",
          evidence: [
            {
              evidenceId: "ev-1",
              title: "上感用药",
              reference: "指南",
              sourceType: "CLINIC_PUBLISHED",
              summary: "用于解热镇痛",
            },
          ],
        },
      ]),
    });

    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const body = generated.json();
    const candidate = body.data.candidates.find(
      (c: { candidateId: string }) => c.candidateId === "l4:cand-ibu",
    );
    expect(candidate).toBeDefined();
    expect(candidate.safety.l4Overall).toBe("BLOCKED");
    expect(candidate.selectable).toBe(false);
    expect(candidate.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
        }),
      ]),
    );

    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:cand-ibu/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-blocked" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("enriches western medication candidate with approved instruction dosage and applies it to draft", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });

    const enrichInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "AMOXICILLIN",
      genericName: "阿莫西林胶囊",
      indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
      contraindications: [{ text: "青霉素过敏" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 5,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...enrichInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });

    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn().mockImplementation(async (d) => d),
      findDraft: vi.fn().mockResolvedValue(null),
      listDrafts: vi.fn().mockResolvedValue([]),
    };

    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(enrichInstruction),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(enrichInstruction)],
        },
      ]),
    });

    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const body = generated.json();
    const candidate = body.data.candidates.find(
      (c: { code: string }) => c.code === "AMOXICILLIN",
    );
    expect(candidate).toBeDefined();
    expect(candidate.instructionStatus).toBe("CONFIRMED");
    // Verify instruction evidence injected
    const instructionEvidence = candidate.evidence.find(
      (e: { evidenceId: string }) => e.evidenceId.startsWith("instruction:"),
    );
    expect(instructionEvidence).toBeDefined();
    expect(instructionEvidence.title).toContain("阿莫西林胶囊 说明书");
    expect(instructionEvidence.sourceFileSha256).toBe(
      ASSUMED_INSTRUCTION_SOURCE_FILE_SHA,
    );
    expect(instructionEvidence.contentSha256).toBe(
      medicationInstructionStructuredContentSha256({
        ...enrichInstruction,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        reviewStatus: "APPROVED",
      }),
    );
    expect(instructionEvidence.contentSha256).not.toBe(
      ASSUMED_INSTRUCTION_SOURCE_FILE_SHA,
    );

    // Apply candidate to draft
    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-7/medication-candidates/${candidate.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "l4-apply-with-instruction" },
    });
    expect(applied.statusCode).toBe(200);
    expect(drafts.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          lines: expect.arrayContaining([
            expect.objectContaining({
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
            }),
          ]),
        }),
      }),
    );
  });

  it("binds the evidenced instruction version when the same drugCode has two reviewed versions", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseV1 = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
    const releaseV2 = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
    for (const [releaseId, versionLabel, contentSha] of [
      [releaseV1, "2024V1", "c1"],
      [releaseV2, "2025V2", "c2"],
    ] as const) {
      await catalogRepo.saveStagedRelease({
        release: {
          id: releaseId,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          datasetId: "instruction-set",
          sourceKind: "SYNTHETIC_TEST_ONLY",
          title: "说明书批次",
          publisher: "NMPA",
          versionLabel,
          licenseKind: "SYNTHETIC_TEST_ONLY",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: contentSha.repeat(32),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "doctor-chief",
          importedAt: "2026-09-18T00:00:00.000Z",
          reviewedBy: null,
          reviewedAt: null,
          isPatientRecord: false,
        },
        audit: {
          id: `${releaseId.slice(0, 8)}-3333-4444-8555-666666666666`,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId,
          actorId: "doctor-chief",
          actorRole: "DOCTOR",
          correlationId: "corr-inst",
          datasetId: "instruction-set",
          contentSha256: contentSha.repeat(32),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-18T00:00:00.000Z",
        },
      });
    }
    const v1 = assumedReviewedInstructionFields({
      id: "11111111-4444-4555-8666-111111111111",
      releaseId: releaseV1,
      drugCode: "AMOXICILLIN",
      genericName: "阿莫西林胶囊",
      indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
      contraindications: [{ text: "青霉素过敏" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 5,
      },
      sourceName: "fixture-assumed-reviewed-v1",
      versionLabel: "2024V1",
    });
    const v2 = assumedReviewedInstructionFields({
      id: "22222222-4444-4555-8666-222222222222",
      releaseId: releaseV2,
      drugCode: "AMOXICILLIN",
      genericName: "阿莫西林胶囊",
      indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
      contraindications: [{ text: "青霉素过敏" }],
      adultDosage: {
        doseAmount: "250",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "bid" as const,
        minDurationDays: 3,
      },
      sourceName: "fixture-assumed-reviewed-v2",
      versionLabel: "2025V2",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId: releaseV1,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...v1,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId: releaseV2,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...v2,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox-v1",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(v1)],
        },
      ]),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const candidate = generated
      .json()
      .data.candidates.find((c: { code: string }) => c.code === "AMOXICILLIN");
    expect(candidate.instructionStatus).toBe("CONFIRMED");
    expect(candidate.dosageInstruction?.doseAmount).toBe("500");
    expect(candidate.dosageInstruction?.frequency).toBe("tid");
    const boundEvidence = candidate.evidence.find((e: { evidenceId: string }) =>
      e.evidenceId.startsWith("instruction:"),
    );
    expect(boundEvidence?.version).toBe("2024V1");
    expect(boundEvidence?.contentSha256).toBe(
      medicationInstructionStructuredContentSha256({
        ...v1,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        reviewStatus: "APPROVED",
      }),
    );
    expect(boundEvidence?.sourceFileSha256).toBe(
      ASSUMED_INSTRUCTION_SOURCE_FILE_SHA,
    );
  });

  it("marks NOT_ESTABLISHED when evidenced instruction lacks original sourceFileSha256", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "cccccccc-1111-4111-8111-cccccccccccc";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "dddddddd-3333-4444-8555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const bare = {
      id: "eeeeeeee-4444-4555-8666-eeeeeeeeeeee",
      releaseId,
      drugCode: "AMOXICILLIN",
      genericName: "阿莫西林胶囊",
      indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
      contraindications: [{ text: "青霉素过敏" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 5,
      },
      sourceName: "fixture-missing-raw-hash",
      versionLabel: "2024V1",
    };
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...bare,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          sourceFileSha256: null,
          reviewStatus: "APPROVED",
        },
      ],
    });
    const evidence = buildMedicationInstructionEvidence({
      ...bare,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      sourceFileSha256: null,
      reviewStatus: "APPROVED",
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox-no-raw",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [evidence],
        },
      ]),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const candidate = generated
      .json()
      .data.candidates.find((c: { code: string }) => c.code === "AMOXICILLIN");
    expect(candidate.instructionStatus).toBe("NOT_ESTABLISHED");
    expect(candidate.dosageInstruction).toBeUndefined();
  });

  it("marks candidate as NOT_ESTABLISHED and rejects apply with 409 when no active instruction exists (P1-5)", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn().mockImplementation(async (d) => d),
      findDraft: vi.fn().mockResolvedValue(null),
      listDrafts: vi.fn().mockResolvedValue([]),
    };

    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [],
        },
      ]),
    });

    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const body = generated.json();
    const candidate = body.data.candidates.find(
      (c: { code: string }) => c.code === "AMOXICILLIN",
    );
    expect(candidate).toBeDefined();
    expect(candidate.instructionStatus).toBe("NOT_ESTABLISHED");

    // Apply candidate to draft MUST fail with 409 and not write to draft
    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-7/medication-candidates/${candidate.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "l4-apply-no-instruction" },
    });
    expect(applied.statusCode).toBe(409);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("does not fake durationDays=3 when instruction lacks minDurationDays and rejects apply with 409 (P1-5)", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-4333-8444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2026-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-8555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });

    const noDurationInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-4555-8666-777777777777",
      releaseId,
      drugCode: "AMOXICILLIN",
      genericName: "阿莫西林胶囊",
      indications: [{ text: "呼吸道感染", icd10Code: "J06.9" }],
      contraindications: [{ text: "青霉素过敏" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        // minDurationDays intentionally omitted
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...noDurationInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });

    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn().mockImplementation(async (d) => d),
      findDraft: vi.fn().mockResolvedValue(null),
      listDrafts: vi.fn().mockResolvedValue([]),
    };

    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:amox",
          kind: "WESTERN_DRUG",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(noDurationInstruction)],
        },
      ]),
    });

    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const body = generated.json();
    const candidate = body.data.candidates.find(
      (c: { code: string }) => c.code === "AMOXICILLIN",
    );
    expect(candidate).toBeDefined();
    expect(candidate.instructionStatus).toBe("CONFIRMED");
    // CRITICAL: candidate MUST NOT have faked durationDays = "3"
    expect(candidate.dosageInstruction?.durationDays).toBeUndefined();

    // Apply candidate to draft MUST fail with 409 because duration is missing/blocked and not save draft
    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-7/medication-candidates/${candidate.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "l4-apply-missing-duration" },
    });
    expect(applied.statusCode).toBe(409);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("rejects apply when confirmed diagnosis ICD does not match instruction indications", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "44444444-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "d".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "55555555-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "d".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const mismatchInstruction = assumedReviewedInstructionFields({
      id: "66666666-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "2型糖尿病", icd10Code: "E11" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...mismatchInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn(),
      findDraft: vi.fn().mockResolvedValue(undefined),
      listDrafts: vi.fn().mockResolvedValue([]),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-mismatch",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(mismatchInstruction)],
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(false);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para-mismatch/apply",
      headers: {
        ...headers,
        "idempotency-key": "l4-apply-indication-mismatch",
      },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("does not match instruction ICD-10 from a SNOMED coding with the same code string", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "99999999-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "e".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "aaaaaaaa-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "e".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const snomedInstruction = assumedReviewedInstructionFields({
      id: "bbbbbbbb-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...snomedInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn(),
      findDraft: vi.fn().mockResolvedValue(undefined),
      listDrafts: vi.fn().mockResolvedValue([]),
    };
    const app = await appWith({
      clinicalRecordGateway: records({
        listConditions: vi.fn().mockResolvedValue([
          {
            id: "cond-snomed-only",
            version: "1",
            encounterId: "encounter-7",
            clinicalStatus: "active",
            verificationStatus: "confirmed",
            code: [
              {
                system: "http://snomed.info/sct",
                code: "J06.9",
                display: "not an ICD-10 coding",
              },
            ],
          },
        ]),
      }),
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-snomed",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(snomedInstruction)],
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(false);
    expect(
      generated
        .json()
        .data.candidates[0].safety.findings.some(
          (item: { code: string }) => item.code === "INDICATION_NOT_MATCHED",
        ),
    ).toBe(true);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para-snomed/apply",
      headers: {
        ...headers,
        "idempotency-key": "l4-apply-snomed-icd-collision",
      },
    });
    expect(applied.statusCode).toBe(409);
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("rejects apply of adultDosage to a pediatric patient", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "77777777-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "e".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "88888888-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "e".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const pediatricInstruction = assumedReviewedInstructionFields({
      id: "99999999-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...pediatricInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn(),
      findDraft: vi.fn().mockResolvedValue(undefined),
      listDrafts: vi.fn().mockResolvedValue([]),
    };
    const pediatricGateway = gateway();
    vi.mocked(pediatricGateway.getDoctorWorkspace).mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "小儿",
        birthDate: "2018-01-15",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    } as never);
    const app = await appWith({
      clinicalGateway: pediatricGateway,
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-child",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(pediatricInstruction)],
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(false);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para-child/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-pediatric" },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("rejects apply when current medication plus candidate is a blocked whole prescription", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "aaaaaaaa-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "f".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "bbbbbbbb-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "f".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const aspirinInstruction = assumedReviewedInstructionFields({
      id: "cccccccc-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "ASPIRIN",
      genericName: "阿司匹林肠溶片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "出血倾向" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 5,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...aspirinInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    await seedPublishedWesternIdentities(
      catalogRepo,
      ["IBUPROFEN", "ASPIRIN"],
      {
        releaseId: "cccccccc-2222-4222-8222-cccccccccccc",
        contentSha256: "44".repeat(32),
      },
    );
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn(),
      findDraft: vi.fn().mockResolvedValue({
        id: "draft-nsaid",
        encounterId: "encounter-7",
        patientId: "patient-7",
        version: 1,
        lines: [
          {
            lineId: "draft-ibu",
            catalogItemId: CATALOG_ID,
            drugCode: "IBUPROFEN",
            drugDisplayName: "布洛芬",
            allergenCodes: [],
            doseAmount: "200",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "1",
            dispensingUnit: "tablet",
            doseUnitLabel: "mg",
            routeLabel: "口服",
            frequencyLabel: "每日三次",
            dispensingUnitLabel: "片",
          },
        ],
      }),
      listDrafts: vi.fn().mockResolvedValue([]),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(aspirinInstruction),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:aspirin-dup",
          kind: "WESTERN_DRUG",
          code: "ASPIRIN",
          displayName: "阿司匹林",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(aspirinInstruction)],
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "ASPIRIN",
        name: "阿司匹林肠溶片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(true);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:aspirin-dup/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-whole-rx" },
      payload: { expectedVersion: 1 },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("WHOLE_PRESCRIPTION_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("applies a matching instruction after reading synthetic FHIR observations", async () => {
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "dddddddd-2222-3333-4444-555555555555";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "a1".repeat(32),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "eeeeeeee-3333-4444-5555-666666666666",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-inst",
        datasetId: "instruction-set",
        contentSha256: "a1".repeat(32),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const warfarinObsInstruction = assumedReviewedInstructionFields({
      id: "ffffffff-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
        maxDurationDays: 7,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...warfarinObsInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    await seedPublishedWesternIdentities(catalogRepo, ["WARFARIN"], {
      releaseId: "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb",
      contentSha256: "22".repeat(32),
    });
    const drafts: PrescriptionDraftRepository = {
      saveDraft: vi.fn().mockImplementation(async (input) => ({
        id: "draft-1",
        encounterId: input.encounterId,
        version: 1,
        ...input.draft,
      })),
      findDraft: vi.fn().mockResolvedValue(undefined),
      listDrafts: vi.fn().mockResolvedValue([]),
    };
    const app = await appWith({
      clinicalRecordGateway: records({
        listAllergies: vi.fn().mockResolvedValue([
          {
            id: "nka-1",
            version: "1",
            clinicalStatus: "active",
            verificationStatus: "confirmed",
            code: [{ system: "http://snomed.info/sct", code: "716186003" }],
            recordedDate: "2026-09-17T00:00:00.000Z",
            recorderReference: "PractitionerRole/role-1",
            noKnownAllergy: true,
          },
        ]),
        listSafetyObservations: vi.fn().mockResolvedValue([
          {
            id: "obs-lab-1",
            version: "1",
            status: "final",
            code: [{ system: "http://snomed.info/sct", code: "235856003" }],
            effectiveDateTime: "2026-09-13T10:00:00.000Z",
          },
        ]),
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-warf",
            version: "1",
            status: "active",
            intent: "order",
            drugCode: "WARFARIN",
            drugDisplayName: "华法林",
          },
        ]),
      }),
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(
          warfarinObsInstruction,
        ),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-obs",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(warfarinObsInstruction)],
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    expect(generated.json().data.candidates[0].selectable).toBe(true);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para-obs/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-obs" },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.signed).toBe(false);
    expect(drafts.saveDraft).toHaveBeenCalledTimes(1);
  });

  it("replays the same apply key and conflicts on a different payload", async () => {
    const saved = {
      id: "rx-replay",
      encounterId: "encounter-7",
      patientId: "patient-7",
      status: "DRAFT_AI_GENERATED",
      version: 1,
      authorId: "doctor-1",
      lines: [],
      provenance: {
        sourceType: "AI_GENERATED",
        authorId: "doctor-1",
        contentHash: "a".repeat(64),
        updatedAt: "2026-09-17T00:00:00.000Z",
      },
      uiCopy: prescriptionUiCopy,
      signGate: {
        allowed: false,
        code: "SAFETY_EVALUATION_MISSING_OR_STALE",
        message: "必须先对当前草稿版本完成安全检查。",
      },
      updatedAt: "2026-09-17T00:00:00.000Z",
    };
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn().mockResolvedValue(saved),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555577";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666677",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-replay",
        datasetId: "instruction-set",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const replayInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777777",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...replayInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(replayInstruction),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(replayInstruction)],
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
          },
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-replay" },
      payload: { expectedVersion: 0 },
    });
    expect(first.statusCode).toBe(200);
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-replay" },
      payload: { expectedVersion: 0 },
    });
    expect(replay.statusCode).toBe(200);
    expect(drafts.saveDraft).toHaveBeenCalledTimes(1);
    const conflict = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-replay" },
      payload: { expectedVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe(
      "MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT",
    );
    const receipt = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/medication-candidate-apply-operations/l4-apply-replay",
      headers,
    });
    expect(receipt.statusCode).toBe(200);
    expect(receipt.json().data.receipt.status).toBe("SUCCEEDED");
    const nurseApp = await appWith({
      principalResolver: principalFor("NURSE"),
      prescriptionDraftRepository: drafts,
    });
    const nurseLookup = await nurseApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/medication-candidate-apply-operations/l4-apply-replay",
      headers,
    });
    expect(nurseLookup.statusCode).toBe(403);
  });

  it("rejects apply when the client expectedVersion does not match the stored draft", async () => {
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue({
        id: "rx-stale",
        encounterId: "encounter-7",
        patientId: "patient-7",
        status: "DRAFT",
        version: 2,
        authorId: "doctor-1",
        lines: [],
        provenance: {
          sourceType: "manual",
          authorId: "doctor-1",
          contentHash: "a".repeat(64),
          updatedAt: "2026-09-17T00:00:00.000Z",
        },
        uiCopy: prescriptionUiCopy,
        signGate: {
          allowed: false,
          code: "SAFETY_EVALUATION_MISSING_OR_STALE",
          message: "必须先对当前草稿版本完成安全检查。",
        },
        updatedAt: "2026-09-17T00:00:00.000Z",
      }),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const catalogRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    const releaseId = "11111111-2222-3333-4444-555555555578";
    await catalogRepo.saveStagedRelease({
      release: {
        id: releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "instruction-set",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书批次",
        publisher: "NMPA",
        versionLabel: "2024V1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "e".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-chief",
        importedAt: "2026-09-18T00:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
        isPatientRecord: false,
      },
      audit: {
        id: "22222222-3333-4444-5555-666666666678",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId,
        actorId: "doctor-chief",
        actorRole: "DOCTOR",
        correlationId: "corr-stale",
        datasetId: "instruction-set",
        contentSha256: "e".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });
    const staleInstruction = assumedReviewedInstructionFields({
      id: "33333333-4444-5555-6666-777777777778",
      releaseId,
      drugCode: "PARACETAMOL",
      genericName: "对乙酰氨基酚片",
      indications: [{ text: "发热", icd10Code: "J06.9" }],
      contraindications: [{ text: "严重肝功能不全" }],
      adultDosage: {
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        minDurationDays: 3,
      },
      sourceName: "官方说明书范本",
      versionLabel: "2024V1",
    });
    await saveReviewedInstructionTestFixture(catalogRepo, {
      releaseId,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      instructions: [
        {
          ...staleInstruction,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          reviewStatus: "APPROVED",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalogRepo,
      prescriptionDraftRepository: drafts,
      clinicPlatformSourceAdoptionStore:
        passingClinicPlatformAdoptionStoreForInstruction(staleInstruction),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          catalogItemId: CATALOG_ID,
          evidence: [assumedInstructionEvidence(staleInstruction)],
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
          },
        },
      ]),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        clinicalCode: "PARACETAMOL",
        name: "对乙酰氨基酚片",
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const applied = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-stale" },
      payload: { expectedVersion: 0 },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("PRESCRIPTION_VERSION_CONFLICT");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
  });

  it("fails closed when generate has no prescription draft repository", async () => {
    const app = await appWith({
      prescriptionDraftRepository: undefined,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-nodraft",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          evidence: [],
        },
      ]),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const candidate = generated.json().data.candidates[0];
    expect(candidate.selectable).toBe(false);
    expect(candidate.safety.l4SafetyPassed).toBe(false);
    expect(candidate.safety.findings[0]).toMatchObject({
      checkKind: "CROSS_FORMULARY_MIX",
      outcome: "ABSTAIN",
      code: "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
    });
  });

  it("fails closed when findDraft throws or returns a draft bound to another patient", async () => {
    const throwingDrafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockRejectedValue(new Error("draft store down")),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const crossedDrafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue({
        id: "draft-other",
        encounterId: "encounter-7",
        patientId: "patient-other",
        version: 1,
        lines: [],
      }),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const proposed = proposerOf([
      {
        candidateId: "l4:para-draft-fail",
        kind: "WESTERN_DRUG",
        code: "PARACETAMOL",
        displayName: "对乙酰氨基酚",
        evidence: [],
      },
    ]);
    for (const drafts of [throwingDrafts, crossedDrafts]) {
      const app = await appWith({
        prescriptionDraftRepository: drafts,
        medicationCandidateProposer: proposed,
      });
      const generated = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/medication-candidates",
        headers,
      });
      expect(generated.statusCode).toBe(200);
      const candidate = generated.json().data.candidates[0];
      expect(candidate.selectable).toBe(false);
      expect(candidate.safety.l4SafetyPassed).toBe(false);
      expect(candidate.safety.findings[0].code).toBe(
        "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
      );
    }
  });

  it("fails closed when an unpublished current-medication or draft code cannot be classified", async () => {
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue({
        id: "draft-unknown",
        encounterId: "encounter-7",
        patientId: "patient-7",
        version: 1,
        lines: [
          {
            lineId: "draft-unknown-line",
            catalogItemId: CATALOG_ID,
            drugCode: "UNKNOWN_COMPOUND",
            drugDisplayName: "未知复方",
            allergenCodes: [],
            doseAmount: "1",
            doseUnit: "tablet",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "1",
            dispensingUnit: "box",
            doseUnitLabel: "片",
            routeLabel: "口服",
            frequencyLabel: "每日三次",
            dispensingUnitLabel: "盒",
          },
        ],
      }),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const unpublishedCurrent = await appWith({
      prescriptionDraftRepository: trustedEmptyDrafts(),
      clinicalRecordGateway: records({
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-unknown",
            patientId: "patient-7",
            status: "active",
            intent: "order",
            drugCode: "UNKNOWN_CODE",
            drugDisplayName: "未知在用药",
            authoredOn: "2026-09-01T00:00:00.000Z",
          },
        ]),
      }),
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-unknown-current",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          evidence: [],
        },
      ]),
    });
    const unpublishedDraft = await appWith({
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-unknown-draft",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          evidence: [],
        },
      ]),
    });
    for (const app of [unpublishedCurrent, unpublishedDraft]) {
      const generated = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/medication-candidates",
        headers,
      });
      expect(generated.statusCode).toBe(200);
      const candidate = generated.json().data.candidates[0];
      expect(candidate.selectable).toBe(false);
      expect(candidate.safety.l4SafetyPassed).toBe(false);
      expect(candidate.safety.findings[0].code).toBe(
        "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
      );
    }
  });

  it("returns 503 when L4 persist is unconfigured and denies clinic admin receipt lookup", async () => {
    const unconfigured = buildApp({
      principalResolver: principalFor("DOCTOR"),
      clinicalGateway: gateway(),
      clinicalRecordGateway: records(),
      safetyRulePackProvider: safetyProvider(),
      knowledgeReferenceCatalogRepository:
        new InMemoryKnowledgeReferenceCatalogRepository(),
      medicationCandidateProposer:
        new KnowledgeBasedMedicationCandidateProposer(),
      drugCatalogReader: drugCatalogReader(),
    });
    apps.push(unconfigured);
    const generated = await unconfigured.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(503);
    expect(generated.json().error.code).toBe(
      "L4_MEDICATION_CANDIDATE_AUDIT_UNCONFIGURED",
    );
    const applied = await unconfigured.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates/l4:para/apply",
      headers: { ...headers, "idempotency-key": "l4-apply-unconfigured" },
      payload: { expectedVersion: 0 },
    });
    expect(applied.statusCode).toBe(503);
    expect(applied.json().error.code).toBe(
      "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
    );
    const admin = await appWith({
      principalResolver: principalFor("CLINIC_ADMIN"),
    });
    const lookup = await admin.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/medication-candidate-apply-operations/l4-apply-replay",
      headers,
    });
    expect(lookup.statusCode).toBe(403);
    expect(lookup.json().error.code).toBe(
      "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
    );
  });
});

describe("medication candidate published TCM formula expansion", () => {
  const HERB_RELEASE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const FORMULA_RELEASE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const GANCAO_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const GANSU_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const GUANGUI_ID = "11111111-1111-4111-8111-111111111111";
  const ROUGUI_ID = "22222222-2222-4222-8222-222222222222";

  function herbRecord(input: {
    id: string;
    code: string;
    name: string;
    clinicId?: string;
    reviewStatus?: KnowledgeHerbRecord["reviewStatus"];
  }): KnowledgeHerbRecord {
    return {
      id: input.id,
      releaseId: HERB_RELEASE_ID,
      tenantId: "tenant-a",
      clinicId: input.clinicId ?? "clinic-a",
      drugType: "TCM_HERB",
      genericName: input.name,
      pinyin: null,
      aliases: null,
      nedlCode: input.code,
      tcmCategory: null,
      tcmNature: null,
      tcmFlavor: null,
      tcmMeridians: null,
      tcmToxicity: null,
      dataSource: "TCM_DB_SYNTHETIC",
      reviewStatus: input.reviewStatus ?? "DRAFT",
      isPatientRecord: false,
    };
  }

  function audit(id: string, releaseId: string, eventType: string) {
    return {
      id,
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      eventType,
      releaseId,
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-t1",
      datasetId: "clinic.formula.CLINIC-INCOMPAT",
      contentSha256: "c".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-19T00:00:00.000Z",
    };
  }

  async function publishRelease(
    catalog: InMemoryKnowledgeReferenceCatalogRepository,
    input: {
      id: string;
      datasetId?: string;
      title: string;
      versionLabel: string;
      contentSha256: string;
      clinicId?: string;
      sourceKind?: KnowledgeSourceKind;
      herbs?: KnowledgeHerbRecord[];
      formulas?: Parameters<
        InMemoryKnowledgeReferenceCatalogRepository["saveStagedRelease"]
      >[0]["formulas"];
    },
  ) {
    const clinicId = input.clinicId ?? "clinic-a";
    const sourceKind: KnowledgeSourceKind = input.sourceKind ?? "INTERNAL";
    const publisher = sourceKind === "OFFICIAL" ? "国家中医药管理局" : "本诊所";
    const licenseKind: WesternKnowledgeLicenseKind =
      sourceKind === "OFFICIAL"
        ? "OFFICIAL_PUBLIC_NOTICE"
        : "FIRST_PARTY_CLINIC_AUTHORED";
    const datasetId = input.datasetId ?? `dataset-${input.id}`;
    await catalog.saveStagedRelease({
      release: {
        id: input.id,
        tenantId: "tenant-a",
        clinicId,
        datasetId,
        sourceKind,
        title: input.title,
        publisher,
        versionLabel: input.versionLabel,
        licenseKind,
        sourceUrl: null,
        sourceRevision: null,
        ...(sourceKind === "OFFICIAL"
          ? {
              sourceProvenance: {
                purpose: "IDENTITY_ONLY" as const,
                sourceFileSha256: input.contentSha256,
                sourceUrl: "https://fixture.example.test/official-identity",
                versionLabel: input.versionLabel,
                licenseReference: "UNIT_TEST_ONLY_OFFICIAL_IDENTITY_NOTICE",
                allowedUse: "clinic-scoped-identity-fields",
              },
            }
          : {}),
        contentSha256: input.contentSha256,
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "doctor-1",
        importedAt: "2026-09-19T00:00:00.000Z",
        isPatientRecord: false,
      },
      ...(input.herbs ? { herbs: input.herbs } : {}),
      ...(input.formulas ? { formulas: input.formulas } : {}),
      audit: {
        ...audit(
          `${input.id.slice(0, 8)}-1111-4111-8111-111111111111`,
          input.id,
          "KNOWLEDGE_RELEASE_IMPORTED",
        ),
        clinicId,
        datasetId,
        contentSha256: input.contentSha256,
      },
    });
    const reviewed = {
      id: input.id,
      tenantId: "tenant-a",
      clinicId,
      datasetId,
      sourceKind,
      title: input.title,
      publisher,
      versionLabel: input.versionLabel,
      licenseKind,
      contentSha256: input.contentSha256,
      rowCount: 1,
      status: "STAGED" as const,
      reviewStatus: "APPROVED" as const,
      importedBy: "doctor-1",
      importedAt: "2026-09-19T00:00:00.000Z",
      reviewedBy:
        sourceKind === "OFFICIAL"
          ? "unit-fixture-independent-reviewer"
          : "doctor-1",
      reviewedAt: "2026-09-19T00:00:00.000Z",
      isPatientRecord: false as const,
    };
    await catalog.saveReviewedRelease({
      release: reviewed,
      audit: {
        ...audit(
          `${input.id.slice(0, 8)}-2222-4222-8222-222222222222`,
          input.id,
          "KNOWLEDGE_RELEASE_APPROVED",
        ),
        clinicId,
        datasetId,
        contentSha256: input.contentSha256,
      },
    });
    await catalog.savePublishedRelease({
      release: { ...reviewed, status: "ACTIVE" },
      audit: {
        ...audit(
          `${input.id.slice(0, 8)}-3333-4333-8333-333333333333`,
          input.id,
          "KNOWLEDGE_RELEASE_ACTIVATED",
        ),
        clinicId,
        datasetId,
        contentSha256: input.contentSha256,
      },
    });
  }

  async function seedIncompatFormula(
    catalog: InMemoryKnowledgeReferenceCatalogRepository,
    compositionOverrides?: Array<Record<string, string>>,
    formulaOverrides?: Partial<KnowledgeTcmFormulaRecord>,
    sourceKind?: KnowledgeSourceKind,
    herbReviewStatus?: KnowledgeHerbRecord["reviewStatus"],
  ) {
    await publishRelease(catalog, {
      id: HERB_RELEASE_ID,
      datasetId: "tcm-herbs-gancao-gansui",
      title: "甘草甘遂饮片",
      versionLabel: "wp22-v1",
      contentSha256: "a".repeat(64),
      sourceKind,
      herbs: [
        herbRecord({
          id: GANCAO_ID,
          code: "gancao",
          name: "甘草",
          reviewStatus: herbReviewStatus,
        }),
        herbRecord({
          id: GANSU_ID,
          code: "gansui",
          name: "甘遂",
          reviewStatus: herbReviewStatus,
        }),
      ],
    });
    await publishRelease(catalog, {
      id: FORMULA_RELEASE_ID,
      datasetId: "clinic.formula.CLINIC-INCOMPAT",
      title: "上呼吸道感染甘草甘遂方",
      versionLabel: "clinic-authored-v1",
      contentSha256: "c".repeat(64),
      sourceKind,
      formulas: [
        {
          id: "formula-incompat",
          releaseId: FORMULA_RELEASE_ID,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          formulaCode: "CLINIC-INCOMPAT",
          formulaName: "上呼吸道感染甘草甘遂方",
          formulaPinyin: null,
          aliases: ["CLINIC-INCOMPAT"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: compositionOverrides ?? [
            {
              herbCode: "gancao",
              role: "JUN",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: GANCAO_ID,
              sourceVersionLabel: "wp22-v1",
              amountG: "6",
              processing: "RAW",
            },
            {
              herbCode: "gansui",
              role: "ZUO",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: GANSU_ID,
              sourceVersionLabel: "wp22-v1",
              amountG: "1.5",
              processing: "PREPARED",
            },
          ],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
          ...formulaOverrides,
        },
      ],
    });
  }

  function formulaProposal(
    code: string,
    name: string,
  ): ProposedMedicationCandidate {
    return {
      candidateId: `l4:${code}`,
      kind: "TCM_FORMULA",
      code,
      displayName: name,
      evidence: [
        {
          evidenceId: `ev:${code}`,
          chunkId: `chunk:${code}`,
          knowledgeDomain: "KB-CLINIC-INTERNAL",
          sourceType: "CLINIC",
          title: name,
          version: "clinic-authored-v1",
          displayLabel: name,
          snippet: `${name}（${code}）`,
          code,
          identityKind: "formula",
          releaseId: FORMULA_RELEASE_ID,
          contentSha256: "c".repeat(64),
          originalSource: "本诊所",
          keywordScore: 0,
          vectorScore: null,
          weightedScore: 0,
          isL4Candidate: false,
          assistanceOnly: true,
        },
      ],
    };
  }

  it("proposes approved formula from clinic knowledge when indications match diagnosis", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(
      catalog,
      undefined,
      {
        reviewStatus: "APPROVED",
        indications: "用于上呼吸道感染",
      },
      "OFFICIAL",
      "APPROVED",
    );
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer:
        new KnowledgeBasedMedicationCandidateProposer(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula).toBeDefined();
    expect(formula.kind).toBe("TCM_FORMULA");
    expect(formula.displayName).toBe("上呼吸道感染甘草甘遂方");
    expect(formula.safety.l4SafetyPassed).toBe(false);
    expect(formula.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          outcome: "BLOCK",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
  });

  it("does not propose a formula whose stored indications are null", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog);
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer:
        new KnowledgeBasedMedicationCandidateProposer(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula).toBeUndefined();
    expect(response.json().data.abstention?.code).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("blocks 十八反 when a published formula candidate is already proposed", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog);
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer: proposerOf([
        formulaProposal("CLINIC-INCOMPAT", "上呼吸道感染甘草甘遂方"),
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          outcome: "BLOCK",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
    expect(formula.safety.l4SafetyPassed).toBe(false);
    expect(formula.selectable).toBe(false);
  });

  it("expands published same-substance totals through the default proposer", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await publishRelease(catalog, {
      id: HERB_RELEASE_ID,
      datasetId: "tcm-herbs-gui",
      title: "桂类饮片",
      versionLabel: "wp22-v1",
      contentSha256: "a".repeat(64),
      herbs: [
        herbRecord({ id: GUANGUI_ID, code: "guangui", name: "官桂" }),
        herbRecord({ id: ROUGUI_ID, code: "rougui", name: "肉桂" }),
      ],
    });
    await publishRelease(catalog, {
      id: FORMULA_RELEASE_ID,
      datasetId: "clinic.formula.CLINIC-DUP",
      title: "上呼吸道感染官桂肉桂方",
      versionLabel: "clinic-authored-v1",
      contentSha256: "c".repeat(64),
      formulas: [
        {
          id: "formula-dup",
          releaseId: FORMULA_RELEASE_ID,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          formulaCode: "CLINIC-DUP",
          formulaName: "上呼吸道感染官桂肉桂方",
          formulaPinyin: null,
          aliases: ["CLINIC-DUP"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: [
            {
              herbCode: "guangui",
              role: "JUN",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: GUANGUI_ID,
              sourceVersionLabel: "wp22-v1",
              amountG: "3",
              processing: "RAW",
            },
            {
              herbCode: "rougui",
              role: "ZUO",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: ROUGUI_ID,
              sourceVersionLabel: "wp22-v1",
              amountG: "3",
              processing: "RAW",
            },
          ],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer: proposerOf([
        formulaProposal("CLINIC-DUP", "上呼吸道感染官桂肉桂方"),
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-DUP",
      );
    expect(formula.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DUPLICATE_HERB",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
        }),
      ]),
    );
    expect(formula.safety.l4SafetyPassed).toBe(false);
  });

  it("abstains a published formula that still lacks amount or processing", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog, [
      {
        herbCode: "gancao",
        role: "JUN",
        sourceReleaseId: HERB_RELEASE_ID,
        sourceRowId: GANCAO_ID,
        sourceVersionLabel: "wp22-v1",
      },
    ]);
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer: proposerOf([
        formulaProposal("CLINIC-INCOMPAT", "上呼吸道感染甘草甘遂方"),
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula.safety.findings[0].code).toBe("TCM_AMOUNT_NOT_ESTABLISHED");
    expect(formula.selectable).toBe(false);
    expect(response.json().data.abstention).toBeNull();
  });

  it("abstains dirty persisted amountG without 500 or KNOWLEDGE_UNAVAILABLE", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog, [
      {
        herbCode: "gancao",
        role: "JUN",
        sourceReleaseId: HERB_RELEASE_ID,
        sourceRowId: GANCAO_ID,
        sourceVersionLabel: "wp22-v1",
        amountG: "abc",
        processing: "RAW",
      },
    ]);
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer: proposerOf([
        formulaProposal("CLINIC-INCOMPAT", "上呼吸道感染甘草甘遂方"),
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.abstention?.code).not.toBe(
      "KNOWLEDGE_UNAVAILABLE",
    );
    const formula = response
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula.safety.findings[0].code).toBe("TCM_AMOUNT_NOT_ESTABLISHED");
    expect(formula.selectable).toBe(false);
    expect(formula.draftOnly).toBe(true);
  });

  it("does not propose a revoked clinic formula", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog);
    await catalog.saveRevokedRelease({
      release: {
        id: FORMULA_RELEASE_ID,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        datasetId: "clinic.formula.CLINIC-INCOMPAT",
        sourceKind: "INTERNAL",
        title: "上呼吸道感染甘草甘遂方",
        publisher: "本诊所",
        versionLabel: "clinic-authored-v1",
        licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
        contentSha256: "c".repeat(64),
        rowCount: 1,
        status: "REVOKED",
        reviewStatus: "APPROVED",
        importedBy: "doctor-1",
        importedAt: "2026-09-19T00:00:00.000Z",
        reviewedBy: "doctor-1",
        reviewedAt: "2026-09-19T00:00:00.000Z",
        isPatientRecord: false,
      },
      audit: audit(
        "eeeeeeee-4444-4444-8444-444444444444",
        FORMULA_RELEASE_ID,
        "KNOWLEDGE_RELEASE_REVOKED",
      ),
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer:
        new KnowledgeBasedMedicationCandidateProposer(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json()
        .data.candidates.some(
          (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
        ),
    ).toBe(false);
  });

  it("does not use another clinic's same formula code", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await publishRelease(catalog, {
      id: HERB_RELEASE_ID,
      datasetId: "tcm-herbs-other",
      title: "甘草甘遂饮片",
      versionLabel: "wp22-v1",
      contentSha256: "a".repeat(64),
      clinicId: "clinic-b",
      herbs: [
        herbRecord({
          id: GANCAO_ID,
          code: "gancao",
          name: "甘草",
          clinicId: "clinic-b",
        }),
        herbRecord({
          id: GANSU_ID,
          code: "gansui",
          name: "甘遂",
          clinicId: "clinic-b",
        }),
      ],
    });
    await publishRelease(catalog, {
      id: FORMULA_RELEASE_ID,
      datasetId: "clinic.formula.CLINIC-INCOMPAT",
      title: "上呼吸道感染甘草甘遂方",
      versionLabel: "clinic-authored-v1",
      contentSha256: "c".repeat(64),
      clinicId: "clinic-b",
      formulas: [
        {
          id: "formula-other",
          releaseId: FORMULA_RELEASE_ID,
          tenantId: "tenant-a",
          clinicId: "clinic-b",
          formulaCode: "CLINIC-INCOMPAT",
          formulaName: "上呼吸道感染甘草甘遂方",
          formulaPinyin: null,
          aliases: ["CLINIC-INCOMPAT"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: [
            {
              herbCode: "gancao",
              role: "JUN",
              sourceReleaseId: HERB_RELEASE_ID,
              sourceRowId: GANCAO_ID,
              sourceVersionLabel: "wp22-v1",
              amountG: "6",
              processing: "RAW",
            },
          ],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
        },
      ],
    });
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      medicationCandidateProposer:
        new KnowledgeBasedMedicationCandidateProposer(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(
      response
        .json()
        .data.candidates.some(
          (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
        ),
    ).toBe(false);
  });

  it("abstains a published formula candidate when an active western medication is already in use", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog);
    await seedPublishedWesternIdentities(catalog, ["AMOXICILLIN"], {
      releaseId: "aaaaaaaa-3333-4333-8333-aaaaaaaaaaaa",
      contentSha256: "33".repeat(32),
    });
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue(undefined),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        formulaProposal("CLINIC-INCOMPAT", "上呼吸道感染甘草甘遂方"),
      ]),
      clinicalRecordGateway: records({
        listMedicationRequests: vi.fn().mockResolvedValue([
          {
            id: "mr-amox",
            patientId: "patient-7",
            status: "active",
            intent: "order",
            drugCode: "AMOXICILLIN",
            drugDisplayName: "阿莫西林胶囊",
            authoredOn: "2026-09-01T00:00:00.000Z",
          },
        ]),
      }),
    });
    const generated = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(generated.statusCode).toBe(200);
    const formula = generated
      .json()
      .data.candidates.find(
        (item: { code: string }) => item.code === "CLINIC-INCOMPAT",
      );
    expect(formula).toBeDefined();
    expect(formula.selectable).toBe(false);
    expect(formula.safety.l4SafetyPassed).toBe(false);
    expect(formula.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CROSS_FORMULARY_MIX",
          outcome: "ABSTAIN",
          code: "CROSS_FORMULARY_UNAVAILABLE",
        }),
      ]),
    );
    const applied = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-7/medication-candidates/${formula.candidateId}/apply`,
      headers: { ...headers, "idempotency-key": "l4-apply-mix" },
      payload: { expectedVersion: 0 },
    });
    expect(applied.statusCode).toBe(409);
    expect(applied.json().error.code).toBe("MEDICATION_CANDIDATE_BLOCKED");
    expect(drafts.saveDraft).not.toHaveBeenCalled();
    expect(drafts.signDraft).not.toHaveBeenCalled();
  });

  it("abstains a western candidate when the encounter draft already has a published herb", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedIncompatFormula(catalog);
    const drafts: PrescriptionDraftRepository = {
      findDraft: vi.fn().mockResolvedValue({
        id: "draft-herb",
        encounterId: "encounter-7",
        patientId: "patient-7",
        version: 1,
        lines: [
          {
            lineId: "draft-gancao",
            catalogItemId: CATALOG_ID,
            drugCode: "gancao",
            drugDisplayName: "甘草",
            allergenCodes: [],
            doseAmount: "6",
            doseUnit: "g",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "1",
            dispensingUnit: "bag",
            doseUnitLabel: "g",
            routeLabel: "口服",
            frequencyLabel: "每日三次",
            dispensingUnitLabel: "袋",
          },
        ],
      }),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    };
    const app = await appWith({
      knowledgeReferenceCatalogRepository: catalog,
      prescriptionDraftRepository: drafts,
      medicationCandidateProposer: proposerOf([
        {
          candidateId: "l4:para-mix",
          kind: "WESTERN_DRUG",
          code: "PARACETAMOL",
          displayName: "对乙酰氨基酚",
          evidence: [],
        },
      ]),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/medication-candidates",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const western = response.json().data.candidates[0];
    expect(western.selectable).toBe(false);
    expect(western.safety.l4SafetyPassed).toBe(false);
    expect(western.safety.findings[0]).toMatchObject({
      checkKind: "CROSS_FORMULARY_MIX",
      outcome: "ABSTAIN",
      code: "CROSS_FORMULARY_UNAVAILABLE",
    });
  });

  it("abstains from an official instruction when retrieval is empty and from a synthetic instruction", async () => {
    async function seedInstruction(
      sourceKind: "OFFICIAL" | "SYNTHETIC_TEST_ONLY",
    ) {
      const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
      const releaseId = "12121212-1212-4121-8121-121212121212";
      await catalog.saveStagedRelease({
        release: {
          id: releaseId,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          datasetId: `instruction-${sourceKind}`,
          sourceKind,
          title: "说明书批次",
          publisher: "NMPA",
          versionLabel: "2024V1",
          licenseKind:
            sourceKind === "OFFICIAL"
              ? "FIRST_PARTY_LICENSED"
              : "SYNTHETIC_TEST_ONLY",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "d".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "doctor-chief",
          importedAt: "2026-09-18T00:00:00.000Z",
          reviewedBy: null,
          reviewedAt: null,
          isPatientRecord: false,
        },
        audit: {
          id: "13131313-1313-4131-8131-131313131313",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId,
          actorId: "doctor-chief",
          actorRole: "DOCTOR",
          correlationId: "corr-inst",
          datasetId: `instruction-${sourceKind}`,
          contentSha256: "d".repeat(64),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-18T00:00:00.000Z",
        },
      });
      await saveReviewedInstructionTestFixture(catalog, {
        releaseId,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        instructions: [
          {
            id: "14141414-1414-4141-8141-141414141414",
            releaseId,
            tenantId: "tenant-a",
            clinicId: "clinic-a",
            drugCode: "AMOXICILLIN",
            genericName: "阿莫西林",
            dosageForm: "胶囊",
            strength: "500mg",
            indications: [{ text: "急性上呼吸道感染", icd10Code: "J06.9" }],
            contraindications: [{ text: "青霉素过敏" }],
            adultDosage: {
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              minDurationDays: 5,
            },
            sourceName: "官方说明书范本",
            versionLabel: "2024V1",
            reviewStatus: "APPROVED",
          },
        ],
      });
      return catalog;
    }

    const official = await appWith({
      knowledgeReferenceCatalogRepository: await seedInstruction("OFFICIAL"),
      drugCatalogReader: drugCatalogReader({
        ...catalogItem(),
        dosageForm: "胶囊",
        specification: "500mg",
      }),
    });
    const officialBody = (
      await official.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/medication-candidates",
        headers,
      })
    ).json().data;
    expect(officialBody.candidates).toEqual([]);
    expect(officialBody.abstention.code).toBe("INSUFFICIENT_EVIDENCE");

    const synthetic = await appWith({
      knowledgeReferenceCatalogRepository: await seedInstruction(
        "SYNTHETIC_TEST_ONLY",
      ),
    });
    const syntheticBody = (
      await synthetic.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/medication-candidates",
        headers,
      })
    ).json().data;
    expect(syntheticBody.candidates).toEqual([]);
    expect(syntheticBody.abstention.code).toBe("INSUFFICIENT_EVIDENCE");
  });
});
