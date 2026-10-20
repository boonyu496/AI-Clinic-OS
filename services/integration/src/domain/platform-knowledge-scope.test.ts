import { describe, expect, it } from "vitest";
import {
  clinicalPlatformInstructionOrAbstain,
  defaultDraftPlatformMetadata,
  isClinicallyUsablePlatformInstruction,
  rejectClinicPlatformPublish,
  rejectClinicSupplementWriteback,
} from "./platform-knowledge-scope.js";

describe("platform knowledge scope", () => {
  it("keeps identity-only drafts non-clinical", () => {
    const draft = defaultDraftPlatformMetadata();
    expect(
      isClinicallyUsablePlatformInstruction({
        ...draft,
        nowIso: "2026-10-20T16:00:00.000Z",
      }),
    ).toBe(false);
    const abstain = clinicalPlatformInstructionOrAbstain({
      ...draft,
      nowIso: "2026-10-20T16:00:00.000Z",
    });
    expect(abstain.ok).toBe(false);
    if (abstain.ok) return;
    expect(abstain.code).toBe("PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE");
  });

  it("requires active approved authorized body before clinical use", () => {
    expect(
      isClinicallyUsablePlatformInstruction({
        knowledgeScope: "PLATFORM",
        publicationStatus: "ACTIVE",
        reviewStatus: "APPROVED",
        licenseStatus: "AUTHORIZED",
        instructionText: "口服，一次1片。",
        validUntil: "2099-01-01T00:00:00.000Z",
        nowIso: "2026-10-20T16:00:00.000Z",
      }),
    ).toBe(true);
  });

  it("rejects expired license window and clinic publish/writeback", () => {
    expect(
      isClinicallyUsablePlatformInstruction({
        knowledgeScope: "PLATFORM",
        publicationStatus: "ACTIVE",
        reviewStatus: "APPROVED",
        licenseStatus: "AUTHORIZED",
        instructionText: "口服，一次1片。",
        validUntil: "2020-01-01T00:00:00.000Z",
        nowIso: "2026-10-20T16:00:00.000Z",
      }),
    ).toBe(false);
    expect(rejectClinicPlatformPublish().code).toBe(
      "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC",
    );
    expect(rejectClinicSupplementWriteback().code).toBe(
      "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN",
    );
  });
});
