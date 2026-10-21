import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { publicPlatformDrugReferenceProjection } from "./platform-drug-reference.js";
import {
  clinicalPlatformInstructionOrAbstain,
  defaultDraftPlatformMetadata,
  isClinicallyUsablePlatformInstruction,
  isPlatformInstructionCurrentlyEligible,
  rejectClinicPlatformPublish,
  rejectClinicSupplementWriteback,
  type PlatformInstructionUsabilityInput,
} from "./platform-knowledge-scope.js";

const usableBody = "口服，一次1片。";
const sha = createHash("sha256").update(usableBody, "utf8").digest("hex");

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
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://platform-shared/pack-v1",
    instructionText: usableBody,
    validUntil: "2099-01-01T00:00:00.000Z",
    versionLabel: "v1",
    contentSha256: sha,
    sourceUri: "https://example.invalid/label/v1",
    sourceLocator: "p.12 §3",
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

  it("accepts FIRST_PARTY_LICENSED + PLATFORM_SHARED as product-instruction positive control", () => {
    expect(isClinicallyUsablePlatformInstruction(usableBase())).toBe(true);
    expect(clinicalPlatformInstructionOrAbstain(usableBase()).ok).toBe(true);
  });

  it("F11: withholds when declared contentSha256 does not match raw UTF8 body bytes", () => {
    const mismatched = usableBase({
      contentSha256: createHash("sha256")
        .update("DIFFERENT BYTES", "utf8")
        .digest("hex"),
    });
    expect(isClinicallyUsablePlatformInstruction(mismatched)).toBe(false);
    expect(clinicalPlatformInstructionOrAbstain(mismatched).ok).toBe(false);
    const projected = publicPlatformDrugReferenceProjection(
      {
        ...mismatched,
        referenceId: "fixture-hash-mismatch",
      },
      mismatched.nowIso,
    );
    expect(projected.clinicallyUsable).toBe(false);
    expect(JSON.stringify(projected)).not.toContain(usableBody);
  });

  it("F11: accepts when contentSha256 matches raw UTF8 body bytes", () => {
    expect(isClinicallyUsablePlatformInstruction(usableBase())).toBe(true);
    const projected = publicPlatformDrugReferenceProjection(
      {
        ...usableBase(),
        referenceId: "fixture-hash-match",
      },
      usableBase().nowIso,
    );
    expect(projected.clinicallyUsable).toBe(true);
    expect(projected.instructionText).toBe(usableBody);
  });

  it("F12: public projection after validUntil uses current now and omits body", () => {
    const base = usableBase({
      validUntil: "2026-10-20T15:11:00.000Z",
    });
    const before = publicPlatformDrugReferenceProjection(
      { ...base, referenceId: "fixture-expiry" },
      "2026-10-20T15:10:00.000Z",
    );
    const after = publicPlatformDrugReferenceProjection(
      { ...base, referenceId: "fixture-expiry" },
      "2026-10-20T15:12:00.000Z",
    );
    expect(before.clinicallyUsable).toBe(true);
    expect(before.instructionText).toBe(usableBody);
    expect(after.clinicallyUsable).toBe(false);
    expect(JSON.stringify(after)).not.toContain(usableBody);
  });

  it("rejects clinic-only/unknown/missing scope or reference", () => {
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ licenseScope: "CLINIC_ONLY" }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ licenseScope: "UNKNOWN" }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ licenseScope: null, licenseReference: null }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({
          licenseReference: null,
          sourceLocator: "p.99 as-if-license",
        }),
      ),
    ).toBe(false);
    expect(
      isClinicallyUsablePlatformInstruction(
        usableBase({ sourceKind: "PHARMACOPOEIA" }),
      ),
    ).toBe(false);
  });

  it.each([
    "SYNTHETIC_TEST_ONLY",
    "OFFICIAL_PUBLIC_NOTICE",
    "FIRST_PARTY_CLINIC_AUTHORED",
    "UNRECOGNIZED_LICENSE",
    "UNKNOWN",
  ])(
    "withholds clinical body for unsupported license kind %s despite shared scope",
    (licenseKind) => {
      const value = usableBase({ licenseKind });
      const projected = publicPlatformDrugReferenceProjection(
        {
          ...value,
          referenceId: "fixture-reference",
          contentSha256: value.contentSha256,
        },
        value.nowIso,
      );
      expect(isClinicallyUsablePlatformInstruction(value)).toBe(false);
      expect(clinicalPlatformInstructionOrAbstain(value).ok).toBe(false);
      expect(projected.clinicallyUsable).toBe(false);
      expect(JSON.stringify(projected)).not.toContain(value.instructionText!);
    },
  );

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
