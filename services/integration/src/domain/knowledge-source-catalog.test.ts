import { describe, expect, it } from "vitest";
import {
  evaluateKnowledgeSourceCatalog,
  knowledgeSourceCatalogCopy,
  type KnowledgeSourceRecord,
} from "./knowledge-source-catalog.js";

const now = new Date("2026-09-14T00:00:00.000Z");

function source(
  overrides: Partial<KnowledgeSourceRecord> = {},
): KnowledgeSourceRecord {
  return {
    id: "src-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    knowledgeDomain: "KB-DRUG-OFFICIAL",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    title: "合成阿莫西林说明书摘要",
    publisher: "AI Clinic OS first-party synthetic leaflet pack",
    version: "aci0128-leaflet-v1",
    publicationDate: "2026-09-08",
    effectiveDate: "2026-09-08",
    expiryDate: null,
    applicability: "合成测试发药核对，不替代法定说明书",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    sourceUrl: null,
    archiveReference: "synth-leaflet-amox-v1",
    chapter: "用法",
    pageOrParagraph: "p.1",
    reviewer: "synthetic-reviewer",
    reviewedAt: "2026-09-08T00:00:00Z",
    licenseReference: "TEST ONLY LICENSE RECEIPT",
    documentStatus: "PUBLISHED",
    checksum: "sha256:synth-amox-v1",
    isPatientRecord: false,
    ...overrides,
  };
}

describe("knowledge source catalog", () => {
  it.each([
    { checksum: null },
    { checksum: "not-an-original-hash" },
    { reviewer: null },
    { reviewedAt: null },
    { licenseReference: null },
    { licenseKind: "SYNTHETIC_TEST_ONLY" as const },
  ])("F01 rejects missing or contradictory official provenance %j", (patch) => {
    const view = evaluateKnowledgeSourceCatalog(
      [
        source({
          sourceKind: "OFFICIAL",
          licenseKind: "FIRST_PARTY_LICENSED",
          checksum: "a".repeat(64),
          ...patch,
        }),
      ],
      now,
    );
    expect(view.state).toBe("insufficient");
    expect(view.abstention?.code).toBe("KNOWLEDGE_SOURCE_INSUFFICIENT");
  });
  it.each([
    { effectiveDate: "2026-10-01" },
    { expiryDate: "invalid-date" },
    { reviewedAt: "2026-10-01T00:00:00Z" },
  ])(
    "does not treat future or malformed source dates as current %j",
    (patch) => {
      expect(evaluateKnowledgeSourceCatalog([source(patch)], now).state).toBe(
        "stale",
      );
    },
  );
  it("abstains when the clinic has no registered sources instead of inventing a pharmacopeia", () => {
    expect(evaluateKnowledgeSourceCatalog([], now)).toMatchObject({
      state: "not-configured",
      sources: [],
      abstention: {
        code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: knowledgeSourceCatalogCopy.notConfigured,
      },
      isPatientRecord: false,
    });
  });

  it("lists current licensed sources with provenance and keeps them out of the patient record", () => {
    const view = evaluateKnowledgeSourceCatalog([source()], now);
    expect(view.state).toBe("ready");
    expect(view.abstention).toBeNull();
    expect(view.sources).toHaveLength(1);
    expect(view.sources[0]?.publisher).toBe(
      "AI Clinic OS first-party synthetic leaflet pack",
    );
    expect(view.sources[0]?.isPatientRecord).toBe(false);
  });

  it("abstains when published sources have expired or been superseded", () => {
    const view = evaluateKnowledgeSourceCatalog(
      [
        source({
          documentStatus: "SUPERSEDED",
          expiryDate: "2026-01-01T00:00:00.000Z",
        }),
      ],
      now,
    );
    expect(view.state).toBe("stale");
    expect(view.abstention?.code).toBe("KNOWLEDGE_SOURCE_STALE");
  });

  it("abstains without merging when two current official sources in the same domain disagree", () => {
    const view = evaluateKnowledgeSourceCatalog(
      [
        source({
          id: "a",
          checksum: "a".repeat(64),
          sourceKind: "OFFICIAL",
          licenseKind: "FIRST_PARTY_LICENSED",
        }),
        source({
          id: "b",
          checksum: "b".repeat(64),
          licenseKind: "FIRST_PARTY_LICENSED",
          title: "另一份现行指南",
          version: "v2",
          sourceKind: "OFFICIAL",
        }),
      ],
      now,
    );
    expect(view.state).toBe("conflict");
    expect(view.abstention?.code).toBe("KNOWLEDGE_SOURCE_CONFLICT");
    expect(view.sources).toHaveLength(2);
  });

  it("abstains when a current source is missing publisher, license, or archive/url", () => {
    const view = evaluateKnowledgeSourceCatalog(
      [
        source({
          publisher: " ",
          sourceUrl: null,
          archiveReference: null,
        }),
      ],
      now,
    );
    expect(view.state).toBe("insufficient");
    expect(view.abstention?.code).toBe("KNOWLEDGE_SOURCE_INSUFFICIENT");
  });
});
