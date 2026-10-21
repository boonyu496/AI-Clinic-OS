import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { PlatformProductInstructionVersionSnapshot } from "./clinic-platform-product-instruction-adoption.js";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";
import type { KnowledgeReleaseSource } from "./knowledge-provenance.js";
import {
  applyInstructionOriginMappingDecision,
  assertClinicInstructionEligibleForPlatformMapping,
  assertPlatformTargetMatchesInstruction,
  projectPublicInstructionOriginMapping,
  unboundMappingProjection,
  validateInstructionOriginMappingDecisionInput,
} from "./clinic-instruction-origin-mapping.js";

const RAW = "ACI0486_DOMAIN_SYNTHETIC_RAW_BYTES_NOT_REAL";
const SHA = createHash("sha256").update(RAW, "utf8").digest("hex");
const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-21T12:00:00.000Z");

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
    indications: [{ text: "假设适应证" }],
    contraindications: [],
    adultDosage: {
      doseAmount: "1",
      doseUnit: "mg",
      route: "oral",
      frequency: "bid",
    },
    sourceName: "假设说明书",
    sourceUrl: "https://example.invalid/docs/product-v1",
    versionLabel: "aci0486-v1",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

function release(
  overrides: Partial<KnowledgeReleaseSource> & {
    status?: string;
    reviewStatus?: string;
    tenantId?: string;
    clinicId?: string;
    id?: string;
  } = {},
) {
  return {
    id: RELEASE_ID,
    tenantId: "ten-a",
    clinicId: "cli-a",
    sourceKind: "INTERNAL",
    title: "假设授权说明书包",
    publisher: "假设出版方",
    versionLabel: "aci0486-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    contentSha256: "b".repeat(64),
    status: "ACTIVE",
    reviewStatus: "APPROVED",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    sourceProvenance: {
      purpose: "STRUCTURED_DRUG_INSTRUCTION" as const,
      sourceFileSha256: SHA,
      sourceUrl: "https://example.invalid/docs/product-v1",
      versionLabel: "aci0486-v1",
      licenseReference: "license://assumed/v1",
      allowedUse: "clinic-scoped-structured-fields",
      productLinks: [
        {
          genericName: "假设通用名（单元测试）",
          approvalNumber: "国药准字H00000001",
          dosageForm: "片剂",
          strength: "10mg",
          manufacturer: "假设生产企业（单元测试）",
        },
      ],
    },
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<PlatformProductInstructionVersionSnapshot> = {},
): PlatformProductInstructionVersionSnapshot {
  return {
    referenceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    approvalNumber: "国药准字H00000001",
    genericName: "假设通用名（单元测试）",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
    versionLabel: "aci0486-v1",
    instructionText: RAW,
    sourceKind: "PRODUCT_INSTRUCTION",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed/v1",
    licenseStatus: "AUTHORIZED",
    validUntil: "2027-01-01T00:00:00.000Z",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    sourceUri: "https://example.invalid/docs/product-v1",
    sourceLocator: "ch.1",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    identityContentSha256: null,
    ...overrides,
  };
}

const drugs = [
  {
    id: "drug-1",
    nedlCode: null,
    genericName: "假设通用名（单元测试）",
    approvalNumber: "国药准字H00000001",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
  },
];

describe("clinic-instruction-origin-mapping domain", () => {
  it("validates CONFIRM tuple and projects unbound/currentlyEffective", () => {
    expect(
      validateInstructionOriginMappingDecisionInput({
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
      }).ok,
    ).toBe(false);
    const ok = validateInstructionOriginMappingDecisionInput({
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "CONFIRM",
      expectedRevision: 0,
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
    });
    expect(ok.ok).toBe(true);
    expect(
      unboundMappingProjection({
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
      }).clinicalSuggestionsEnabled,
    ).toBe(false);
    const bound = projectPublicInstructionOriginMapping({
      record: {
        tenantId: "ten-a",
        clinicId: "cli-a",
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        status: "BOUND",
        revision: 1,
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        practitionerReference: "PractitionerRole/d1",
        actorId: "doctor-1",
        decidedAt: NOW.toISOString(),
        correlationId: "c1",
      },
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      platformGate: {
        currentlyEligible: false,
        ready: false,
        catalogState: "insufficient",
        abstentionCode: "X",
        abstentionMessage: "expired",
        reason: "invalidated",
      },
    });
    expect(bound.currentlyEffective).toBe(false);
  });

  it("rejects clinic-authored release and hash/product mismatch; CAS revoke rules", () => {
    expect(
      assertClinicInstructionEligibleForPlatformMapping({
        release: release({
          licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
          sourceKind: "INTERNAL",
          sourceProvenance: null,
        }),
        instruction: instruction(),
        drugs,
        tenantId: "ten-a",
        clinicId: "cli-a",
        now: NOW,
      }),
    ).toMatchObject({ ok: false });

    expect(
      assertPlatformTargetMatchesInstruction({
        instruction: instruction({ sourceFileSha256: "c".repeat(64) }),
        release: release(),
        snapshot: snapshot(),
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        now: NOW,
      }),
    ).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_RAW_HASH_MISMATCH",
    });

    expect(
      assertPlatformTargetMatchesInstruction({
        instruction: instruction({ genericName: "其他名" }),
        release: release(),
        snapshot: snapshot(),
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        now: NOW,
      }),
    ).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_PRODUCT_IDENTITY_MISMATCH",
    });

    const matched = assertPlatformTargetMatchesInstruction({
      instruction: instruction(),
      release: release(),
      snapshot: snapshot(),
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
      now: NOW,
    });
    expect(matched.ok).toBe(true);

    expect(
      applyInstructionOriginMappingDecision({
        current: null,
        decision: "REVOKE",
        expectedRevision: 0,
        sourceId: null,
        versionId: null,
        contentSha256: null,
        practitionerReference: "PractitionerRole/d1",
        actorId: "doctor-1",
        decidedAt: NOW.toISOString(),
        correlationId: "c1",
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        tenantId: "ten-a",
        clinicId: "cli-a",
      }),
    ).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_TRANSITION_CONFLICT",
    });

    const confirmed = applyInstructionOriginMappingDecision({
      current: null,
      decision: "CONFIRM",
      expectedRevision: 0,
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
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
    expect(confirmed.next.revision).toBe(1);
    expect(
      applyInstructionOriginMappingDecision({
        current: confirmed.next,
        decision: "CONFIRM",
        expectedRevision: 0,
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        practitionerReference: "PractitionerRole/d1",
        actorId: "doctor-1",
        decidedAt: NOW.toISOString(),
        correlationId: "c1",
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        tenantId: "ten-a",
        clinicId: "cli-a",
      }),
    ).toMatchObject({
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
    });
  });
});
