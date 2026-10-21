import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  evaluateSelectedPlatformProductInstructionForAdoption,
  PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT,
  projectPublicProductInstructionVersion,
  type PlatformProductInstructionVersionSnapshot,
} from "./clinic-platform-product-instruction-adoption.js";

const BODY = "ACI0484_ASSUMED_PRODUCT_INSTRUCTION_BODY_FOR_UNIT";
const SHA = createHash("sha256").update(BODY, "utf8").digest("hex");
const NOW = new Date("2026-10-21T12:00:00.000Z");

function eligibleSnapshot(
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
    versionLabel: "aci0484-assumed-v1",
    instructionText: BODY,
    sourceKind: "PRODUCT_INSTRUCTION",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/product-v1",
    licenseStatus: "AUTHORIZED",
    validUntil: "2027-01-01T00:00:00.000Z",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    sourceUri: "https://example.invalid/docs/product-v1",
    sourceLocator: "ch.1/p.1",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    identityContentSha256: null,
    ...overrides,
  };
}

describe("clinic-platform-product-instruction-adoption domain", () => {
  it("allows ADOPT when version hash covers nullable identity hash", () => {
    const gate = evaluateSelectedPlatformProductInstructionForAdoption({
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
      snapshot: eligibleSnapshot({ identityContentSha256: null }),
      now: NOW,
    });
    expect(gate.currentlyEligible).toBe(true);
    expect(gate.ready).toBe(false);
    expect(gate.catalogState).toBe("ready");
  });

  it("denies wrong ref/version/hash/kind, missing body, synthetic, revoked, expired, license", () => {
    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "other-ref",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot(),
        now: NOW,
      }).reason,
    ).toBe("reference-mismatch");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: null,
        now: NOW,
      }).reason,
    ).toBe("missing");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: "b".repeat(64),
        snapshot: eligibleSnapshot(),
        now: NOW,
      }).reason,
    ).toBe("hash-mismatch");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({ sourceKind: "PHARMACOPOEIA" }),
        now: NOW,
      }).reason,
    ).toBe("kind-mismatch");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({
          sourceUri: "https://example.invalid/synthetic-fixture",
        }),
        now: NOW,
      }).reason,
    ).toBe("synthetic");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({ currentlyEligible: false }),
        now: NOW,
      }).reason,
    ).toBe("invalidated");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({
          validUntil: "2026-01-01T00:00:00.000Z",
        }),
        now: NOW,
      }).reason,
    ).toBe("expired");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({ licenseStatus: "MISSING" }),
        now: NOW,
      }).reason,
    ).toBe("license");

    expect(
      evaluateSelectedPlatformProductInstructionForAdoption({
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        snapshot: eligibleSnapshot({ instructionText: "" }),
        now: NOW,
      }).reason,
    ).toBe("missing-body");
  });

  it("projects public metadata without body or private license fields", () => {
    const snapshot = eligibleSnapshot();
    const gate = evaluateSelectedPlatformProductInstructionForAdoption({
      sourceId: snapshot.referenceId,
      versionId: snapshot.versionId,
      contentSha256: snapshot.contentSha256,
      snapshot,
      now: NOW,
    });
    const publicView = projectPublicProductInstructionVersion({
      snapshot,
      platformGate: gate,
    });
    expect(publicView).toMatchObject({
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
      versionLabel: "aci0484-assumed-v1",
    });
    expect(publicView).not.toHaveProperty("instructionText");
    expect(publicView).not.toHaveProperty("licenseReference");
    expect(publicView).not.toHaveProperty("sourceUri");
    expect(PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT).toBe(100);
  });
});
