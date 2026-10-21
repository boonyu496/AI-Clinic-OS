import { describe, expect, it } from "vitest";
import {
  evaluatePlatformKnowledgeSourceCatalog,
  isReadyPlatformKnowledgeSource,
  platformKnowledgeSourceCopy,
  publicPlatformKnowledgeSource,
  type PlatformKnowledgeSourceVersion,
} from "./platform-knowledge-source.js";

const now = new Date("2026-10-21T00:00:00.000Z");
const sha = "a".repeat(64);

function source(
  overrides: Partial<PlatformKnowledgeSourceVersion> = {},
): PlatformKnowledgeSourceVersion {
  return {
    sourceId: "plat-pharmacopoeia-1",
    versionId: "ver-pharmacopoeia-1",
    sourceKind: "PHARMACOPOEIA",
    title: "合成药典条目（测试）",
    publisher: "AI Clinic OS synthetic pharmacopoeia fixture",
    versionLabel: "aci0479-synth-v1",
    effectiveDate: "2026-01-01",
    validUntil: "2027-01-01T00:00:00.000Z",
    applicability: "合成测试出处元数据，不替代法定药典或剂量",
    contentSha256: sha,
    chapter: "通则",
    pageOrParagraph: "p.1",
    sourceUrl: "https://example.invalid/synthetic-fixture/pharmacopoeia-v1",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://synthetic-test-only/aci0479-pharmacopoeia",
    licenseStatus: "AUTHORIZED",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    importedBy: "ingest-adapter",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    isSyntheticTestOnly: true,
    ...overrides,
  };
}

describe("platform knowledge source catalog", () => {
  it("treats an empty catalog as not-configured without inventing pharmacopoeia text", () => {
    expect(evaluatePlatformKnowledgeSourceCatalog([], now)).toMatchObject({
      state: "not-configured",
      sources: [],
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: platformKnowledgeSourceCopy.notConfigured,
      },
    });
  });

  it("returns ready synthetic metadata and keeps categories out of product-instruction dose", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source(),
        source({
          sourceId: "plat-guidance-1",
          versionId: "ver-guidance-1",
          sourceKind: "OFFICIAL_GUIDANCE",
          title: "合成官方指南条目（测试）",
          contentSha256: "b".repeat(64),
          sourceUrl:
            "https://example.invalid/synthetic-fixture/official-guidance-v1",
          licenseReference: "license://synthetic-test-only/aci0479-guidance",
        }),
        source({
          sourceId: "plat-classic-1",
          versionId: "ver-classic-1",
          sourceKind: "CLASSIC",
          title: "合成古籍条目（测试）",
          contentSha256: "c".repeat(64),
          sourceUrl: "https://example.invalid/synthetic-fixture/classic-v1",
          licenseReference: "license://synthetic-test-only/aci0479-classic",
        }),
      ],
      now,
    );
    expect(view.state).toBe("ready");
    expect(view.sources.map((item) => item.sourceKind)).toEqual([
      "PHARMACOPOEIA",
      "OFFICIAL_GUIDANCE",
      "CLASSIC",
    ]);
    expect(
      view.sources.every((item) => item.ownershipScope === "PLATFORM"),
    ).toBe(true);
    expect(view.sources.every((item) => !("licenseReference" in item))).toBe(
      true,
    );
    expect(platformKnowledgeSourceCopy.categoryNotInstruction).toMatch(
      /不转成具体药品说明书/,
    );
  });

  it.each([
    { licenseScope: "UNKNOWN" as const },
    { licenseScope: "CLINIC_ONLY" as const },
    { licenseKind: "FIRST_PARTY_CLINIC_AUTHORED" },
    { licenseReference: null },
    { licenseStatus: "MISSING" as const },
    { reviewStatus: "UNREVIEWED" as const },
    { publicationStatus: "DRAFT" as const },
    { reviewedBy: "ingest-adapter" },
    { reviewedAt: null },
    { contentSha256: "not-a-hash" },
    { sourceUrl: null },
    { currentlyEligible: false },
    { validUntil: "2026-01-01T00:00:00.000Z" },
    { effectiveDate: "2026-12-01" },
  ])("rejects non-ready platform metadata %j", (patch) => {
    expect(isReadyPlatformKnowledgeSource(source(patch), now)).toBe(false);
  });

  it("does not treat an official webpage alone as a license grant", () => {
    expect(
      isReadyPlatformKnowledgeSource(
        source({
          isSyntheticTestOnly: false,
          licenseKind: "FIRST_PARTY_LICENSED",
          licenseScope: "UNKNOWN",
          licenseReference: null,
          sourceUrl: "https://www.nhc.gov.cn/some-notice",
        }),
        now,
      ),
    ).toBe(false);
  });

  it("fails closed on conflicting ready versions of the same category", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source({ contentSha256: "d".repeat(64) }),
        source({
          versionId: "ver-pharmacopoeia-2",
          versionLabel: "aci0479-synth-v2",
          contentSha256: "e".repeat(64),
          sourceUrl:
            "https://example.invalid/synthetic-fixture/pharmacopoeia-v2",
        }),
      ],
      now,
    );
    expect(view.state).toBe("conflict");
    expect(view.sources).toHaveLength(2);
    expect(view.abstention?.code).toBe("PLATFORM_KNOWLEDGE_SOURCE_CONFLICT");
  });

  it("public projection allowlists metadata and strips private license reference", () => {
    const projected = publicPlatformKnowledgeSource(source());
    expect(projected).toMatchObject({
      sourceId: "plat-pharmacopoeia-1",
      versionId: "ver-pharmacopoeia-1",
      sourceKind: "PHARMACOPOEIA",
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    });
    expect(projected).not.toHaveProperty("licenseReference");
    expect(projected).not.toHaveProperty("importedBy");
    expect(JSON.stringify(projected)).not.toMatch(
      /dose|instructionText|patient/i,
    );
  });

  it("marks revoked or expired active rows as stale without returning ready sources", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source({
          publicationStatus: "REVOKED",
          currentlyEligible: false,
        }),
      ],
      now,
    );
    expect(view.state).toBe("stale");
    expect(view.sources).toEqual([]);
  });

  it("marks ACTIVE rows with clinic-only license as insufficient", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [source({ licenseScope: "CLINIC_ONLY" })],
      now,
    );
    expect(view.state).toBe("insufficient");
    expect(view.sources).toEqual([]);
  });
});
