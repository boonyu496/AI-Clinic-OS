import { describe, expect, it } from "vitest";
import {
  evaluatePlatformKnowledgeSourceCatalog,
  isPublicHttpDisplayLocator,
  isReadyPlatformKnowledgeSource,
  platformKnowledgeSourceCopy,
  publicPlatformKnowledgeSource,
  type PlatformKnowledgeSourceVersion,
} from "./platform-knowledge-source.js";

const now = new Date("2026-10-21T00:00:00.000Z");
const sha = "a".repeat(64);

/** Assumed FIRST_PARTY unit fixture — not a real license or publication claim. */
function source(
  overrides: Partial<PlatformKnowledgeSourceVersion> = {},
): PlatformKnowledgeSourceVersion {
  return {
    sourceId: "plat-pharmacopoeia-1",
    versionId: "ver-pharmacopoeia-1",
    sourceKind: "PHARMACOPOEIA",
    title: "假设药典元数据（单元测试）",
    publisher: "AI Clinic OS assumed first-party unit fixture",
    versionLabel: "aci0479-assumed-v1",
    effectiveDate: "2026-01-01",
    validUntil: "2027-01-01T00:00:00.000Z",
    applicability: "假设单元测试出处元数据，不替代法定药典或剂量",
    contentSha256: sha,
    chapter: "通则",
    pageOrParagraph: "p.1",
    sourceUrl: "https://example.invalid/docs/pharmacopoeia-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/aci0479-pharmacopoeia",
    licenseStatus: "AUTHORIZED",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    importedBy: "ingest-adapter",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    isSyntheticTestOnly: false,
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

  it("returns ready assumed first-party metadata and keeps categories out of product-instruction dose", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source(),
        source({
          sourceId: "plat-guidance-1",
          versionId: "ver-guidance-1",
          sourceKind: "OFFICIAL_GUIDANCE",
          title: "假设官方指南元数据（单元测试）",
          contentSha256: "b".repeat(64),
          sourceUrl: "https://example.invalid/docs/official-guidance-v1",
          licenseReference: "license://assumed-first-party/aci0479-guidance",
        }),
        source({
          sourceId: "plat-classic-1",
          versionId: "ver-classic-1",
          sourceKind: "CLASSIC",
          title: "假设古籍元数据（单元测试）",
          contentSha256: "c".repeat(64),
          sourceUrl: "https://example.invalid/docs/classic-v1",
          licenseReference: "license://assumed-first-party/aci0479-classic",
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
    expect(
      view.sources.every((item) => item.isSyntheticTestOnly === false),
    ).toBe(true);
    expect(view.sources.every((item) => !("licenseReference" in item))).toBe(
      true,
    );
    expect(platformKnowledgeSourceCopy.categoryNotInstruction).toMatch(
      /不转成具体药品说明书/,
    );
  });

  it("lets unrelated canonical sources of the same category coexist", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source(),
        source({
          sourceId: "plat-pharmacopoeia-2",
          versionId: "ver-pharmacopoeia-other",
          title: "假设另一药典元数据（单元测试）",
          contentSha256: "b".repeat(64),
          sourceUrl: "https://example.invalid/docs/pharmacopoeia-other-v1",
          licenseReference:
            "license://assumed-first-party/aci0479-pharmacopoeia-2",
        }),
      ],
      now,
    );
    expect(view.state).toBe("ready");
    expect(view.sources).toHaveLength(2);
  });

  it("rejects synthetic-only rows from production readiness", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source({
          isSyntheticTestOnly: true,
          licenseKind: "SYNTHETIC_TEST_ONLY",
          sourceUrl:
            "https://example.invalid/synthetic-fixture/pharmacopoeia-v1",
          licenseReference:
            "license://synthetic-test-only/aci0479-pharmacopoeia",
        }),
      ],
      now,
    );
    expect(view.state).not.toBe("ready");
    expect(view.sources).toEqual([]);
    expect(
      isReadyPlatformKnowledgeSource(
        source({
          isSyntheticTestOnly: true,
          licenseKind: "SYNTHETIC_TEST_ONLY",
          sourceUrl:
            "https://example.invalid/synthetic-fixture/pharmacopoeia-v1",
        }),
        now,
      ),
    ).toBe(false);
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
    { sourceId: " " },
    { versionId: " " },
  ])("rejects non-ready platform metadata %j", (patch) => {
    expect(isReadyPlatformKnowledgeSource(source(patch), now)).toBe(false);
  });

  it.each([
    "file:///D:/Temp/PRIVATE_OPERATOR_ARCHIVE/source.pdf",
    "D:\\Temp\\PRIVATE_OPERATOR_ARCHIVE\\source.pdf",
    "\\\\server\\PRIVATE_OPERATOR_ARCHIVE\\source.pdf",
    "https://operator:PRIVATE_OPERATOR_ARCHIVE@example.invalid/source.pdf",
  ])(
    "rejects private path/credential locators without projecting them: %s",
    (sourceUrl) => {
      expect(isPublicHttpDisplayLocator(sourceUrl)).toBe(false);
      const view = evaluatePlatformKnowledgeSourceCatalog(
        [source({ sourceUrl })],
        now,
      );
      expect(view.state).not.toBe("ready");
      expect(view.sources).toEqual([]);
      expect(JSON.stringify(view)).not.toContain("PRIVATE_OPERATOR_ARCHIVE");
      expect(
        publicPlatformKnowledgeSource(source({ sourceUrl })).sourceUrl,
      ).toBeNull();
    },
  );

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

  it("fails closed on conflicting ready versions of the same canonical source", () => {
    const view = evaluatePlatformKnowledgeSourceCatalog(
      [
        source({ contentSha256: "d".repeat(64) }),
        source({
          versionId: "ver-pharmacopoeia-2",
          versionLabel: "aci0479-assumed-v2",
          contentSha256: "e".repeat(64),
          sourceUrl: "https://example.invalid/docs/pharmacopoeia-v2",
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
    expect(projected.isPatientRecord).toBe(false);
    expect(projected).not.toHaveProperty("licenseReference");
    expect(projected).not.toHaveProperty("importedBy");
    expect(projected).not.toHaveProperty("dose");
    expect(projected).not.toHaveProperty("instructionText");
    expect(JSON.stringify(projected)).not.toMatch(/"dose"|"instructionText"/);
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
