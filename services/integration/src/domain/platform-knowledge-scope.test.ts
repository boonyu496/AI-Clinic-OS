import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  clinicalPlatformInstructionOrAbstain,
  defaultDraftPlatformMetadata,
  isClinicallyUsablePlatformInstruction,
  isPlatformInstructionCurrentlyEligible,
  rejectClinicPlatformPublish,
  rejectClinicSupplementWriteback,
  type PlatformInstructionUsabilityInput,
} from "./platform-knowledge-scope.js";

const sha = createHash("sha256").update("body-v1").digest("hex");

function usableBase(
  overrides: Partial<PlatformInstructionUsabilityInput> = {},
): PlatformInstructionUsabilityInput {
  return {
    knowledgeScope: "PLATFORM",
    sourceKind: "PRODUCT_INSTRUCTION",
    publicationStatus: "ACTIVE",
    reviewStatus: "APPROVED",
    licenseStatus: "AUTHORIZED",
    licenseKind: "FIRST_PARTY_LICENSED",
    instructionText: "口服，一次1片。",
    validUntil: "2099-01-01T00:00:00.000Z",
    versionLabel: "v1",
    contentSha256: sha,
    sourceUri: "https://example.invalid/label/v1",
    sourceLocator: "license://pack/v1#sec-1",
    importedBy: "ingest-adapter",
    reviewedBy: "reviewer-physician",
    reviewedAt: "2026-10-01T00:00:00.000Z",
    approvalNumber: "国药准字H53020638",
    genericName: "地塞米松磷酸钠注射液",
    dosageForm: "注射剂",
    strength: "1ml:5mg",
    manufacturer: "辰欣药业股份有限公司",
    currentlyEligible: true,
    nowIso: "2026-10-20T16:00:00.000Z",
    ...overrides,
  };
}

describe("platform knowledge scope", () => {
  it("keeps identity-only drafts non-clinical", () => {
    const draft = defaultDraftPlatformMetadata();
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({
          ...draft,
          approvalNumber: "x",
          genericName: "x",
          dosageForm: "x",
          strength: "x",
          manufacturer: "x",
          contentSha256: null,
        }),
      ),
    ).toBe(false);
  });

  it("requires provenance, independent review, and PRODUCT_INSTRUCTION only", () => {
    expect(isClinicallyUsablePlatformInstruction(usableBase())).toBe(true);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({
          sourceUri: null,
          sourceLocator: null,
          reviewedBy: null,
          reviewedAt: null,
          licenseKind: "UNKNOWN",
        }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ sourceKind: "PHARMACOPOEIA" }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ sourceKind: "CLASSIC" }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ sourceKind: "OFFICIAL_GUIDANCE" }),
      ),
    ).toBe(false);
    expect(
      clinicalPlatformInstructionOrAbstain(
        usableBase({ sourceKind: "PHARMACOPOEIA" }),
      ).ok,
    ).toBe(false);
  });

  it("treats eligibility revoke events as currently ineligible", () => {
    expect(
      isPlatformInstructionCurrentlyEligible(
        [
          {
            eventKind: "REVOKED",
            effectiveAt: "2026-10-19T00:00:00.000Z",
          },
        ],
        "2026-10-20T16:00:00.000Z",
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ currentlyEligible: false }),
      ),
    ).toBe(false);
    expect(rejectClinicPlatformPublish().code).toBe(
      "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC",
    );
    expect(rejectClinicSupplementWriteback().code).toBe(
      "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN",
    );
  });
});
