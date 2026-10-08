import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { InMemoryKnowledgeRetrievalChunkRepository } from "../adapters/construction/in-memory-knowledge-retrieval-chunk-repository.js";
import { DeterministicKnowledgeEmbeddingProvider } from "../adapters/knowledge/deterministic-knowledge-embedding-provider.js";
import type { KnowledgeEmbeddingProvider } from "../ports/knowledge-embedding-provider.js";
import {
  indexClinicPublishedKnowledge,
  searchClinicPublishedKnowledge,
} from "./knowledge-retrieval-entry.js";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";

async function stagedThenPublished() {
  const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
  await catalog.saveStagedRelease({
    release: {
      id: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成西药夹具",
      publisher: "synthetic",
      versionLabel: "wp21-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "DRAFT",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      isPatientRecord: false,
    },
    drugs: [
      {
        id: "eeeeeeee-5555-4555-8555-555555555555",
        releaseId: RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        drugType: "WESTERN",
        genericName: "合成示范西药",
        pinyin: null,
        aliases: null,
        approvalNumber: null,
        atcCode: null,
        nedlCode: "SYN-001",
        dosageForm: "片剂",
        strength: "0.25g",
        manufacturer: null,
        dataSource: "NEDL_SYNTHETIC",
        reviewStatus: "DRAFT",
        isPatientRecord: false,
      },
    ],
    audit: {
      id: "cccccccc-3333-4333-8333-333333333333",
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: RELEASE_ID,
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-import",
      datasetId: "nedl-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T00:00:00.000Z",
    },
  });
  await catalog.saveReviewedRelease({
    release: {
      id: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成西药夹具",
      publisher: "synthetic",
      versionLabel: "wp21-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "APPROVED",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-17T01:00:00.000Z",
      isPatientRecord: false,
    },
    audit: {
      id: "bbbbbbbb-2222-4222-8222-222222222222",
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_APPROVED",
      releaseId: RELEASE_ID,
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-review",
      datasetId: "nedl-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T01:00:00.000Z",
    },
  });
  await catalog.savePublishedRelease({
    release: {
      id: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      title: "合成西药夹具",
      publisher: "synthetic",
      versionLabel: "wp21-v1",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      importedBy: "importer@host",
      importedAt: "2026-09-17T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-17T01:00:00.000Z",
      isPatientRecord: false,
    },
    audit: {
      id: "dddddddd-4444-4444-8444-444444444444",
      tenantId: "ten_a",
      clinicId: "cli_a",
      eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
      releaseId: RELEASE_ID,
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-publish",
      datasetId: "nedl-2026-synthetic",
      contentSha256: "a".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-17T02:00:00.000Z",
    },
  });
  return catalog;
}

describe("searchClinicPublishedKnowledge", () => {
  it("F03 excludes unverified legacy releases even when they have a cached published vector", async () => {
    const catalog = await stagedThenPublished();
    const chunkRepository = new InMemoryKnowledgeRetrievalChunkRepository();
    await indexClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      catalog,
      chunkRepository,
      embeddingProvider: new DeterministicKnowledgeEmbeddingProvider(),
    });
    catalog.releases[0]!.sourceKind = "OFFICIAL"; // historical contradictory row, no trusted receipt
    const result = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
      chunkRepository,
    });
    expect(result.state).toBe("empty");
    expect(result.items).toHaveLength(0);
  });
  it("searches only ACTIVE+APPROVED identity and ignores other clinics", async () => {
    const catalog = await stagedThenPublished();
    const ready = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
    });
    expect(ready.state).toBe("ready");
    expect(ready.items[0]?.code).toBe("SYN-001");
    expect(ready.isL4).toBe(false);
    expect(ready.retrievalMode).toBe("KEYWORD_ONLY");

    const otherClinic = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_b",
      query: "合成示范西药",
      catalog,
    });
    expect(otherClinic.state).toBe("empty");
    expect(otherClinic.abstention?.code).toBe("EMPTY_PUBLISHED_KNOWLEDGE");
  });

  it("does not search REVOKED knowledge after withdrawal", async () => {
    const catalog = await stagedThenPublished();
    const ready = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
    });
    expect(ready.state).toBe("ready");
    await catalog.saveRevokedRelease({
      release: {
        id: RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "nedl-2026-synthetic",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "合成西药夹具",
        publisher: "synthetic",
        versionLabel: "wp21-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        contentSha256: "a".repeat(64),
        rowCount: 1,
        status: "REVOKED",
        reviewStatus: "APPROVED",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        reviewedBy: "doctor-1",
        reviewedAt: "2026-09-17T01:00:00.000Z",
        isPatientRecord: false,
      },
      audit: {
        id: "dddddddd-4444-4444-8444-444444444444",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_REVOKED",
        releaseId: RELEASE_ID,
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-revoke",
        datasetId: "nedl-2026-synthetic",
        contentSha256: "a".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T02:00:00.000Z",
      },
    });
    const withdrawn = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
    });
    expect(withdrawn.state).toBe("empty");
    expect(withdrawn.abstention?.code).toBe("EMPTY_PUBLISHED_KNOWLEDGE");
  });

  it("does not search STAGED drafts and can persist synthetic embeddings", async () => {
    const catalog = new InMemoryKnowledgeReferenceCatalogRepository();
    await catalog.saveStagedRelease({
      release: {
        id: RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "nedl-2026-synthetic",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "合成西药夹具",
        publisher: "synthetic",
        versionLabel: "wp21-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "a".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-17T00:00:00.000Z",
        isPatientRecord: false,
      },
      drugs: [
        {
          id: "eeeeeeee-5555-4555-8555-555555555555",
          releaseId: RELEASE_ID,
          tenantId: "ten_a",
          clinicId: "cli_a",
          drugType: "WESTERN",
          genericName: "合成示范西药",
          pinyin: null,
          aliases: null,
          approvalNumber: null,
          atcCode: null,
          nedlCode: "SYN-001",
          dosageForm: "片剂",
          strength: "0.25g",
          manufacturer: null,
          dataSource: "NEDL_SYNTHETIC",
          reviewStatus: "DRAFT",
          isPatientRecord: false,
        },
      ],
      audit: {
        id: "cccccccc-3333-4333-8333-333333333333",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: RELEASE_ID,
        actorId: "importer@host",
        actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
        correlationId: "corr-import",
        datasetId: "nedl-2026-synthetic",
        contentSha256: "a".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });
    const draft = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
    });
    expect(draft.state).toBe("empty");

    const published = await stagedThenPublished();
    const chunks = new InMemoryKnowledgeRetrievalChunkRepository();
    const embeddings = new DeterministicKnowledgeEmbeddingProvider();
    const indexed = await indexClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      catalog: published,
      chunkRepository: chunks,
      embeddingProvider: embeddings,
    });
    expect(indexed.indexed).toBe(1);
    expect(indexed.isL4).toBe(false);
    const hybrid = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog: published,
      chunkRepository: chunks,
      embeddingProvider: embeddings,
    });
    expect(hybrid.retrievalMode).toBe("HYBRID");
    expect(hybrid.items[0]?.vectorScore).not.toBeNull();
  });

  it("does not search DRAFT or REJECTED children of an ACTIVE release", async () => {
    const catalog = await stagedThenPublished();
    catalog.drugs[0]!.reviewStatus = "DRAFT";
    const draftOnly = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "SYN-001",
      catalog,
    });
    expect(draftOnly.state).toBe("empty");
    expect(draftOnly.items).toEqual([]);

    catalog.drugs.push({
      ...catalog.drugs[0]!,
      id: "ffffffff-6666-4666-8666-666666666666",
      genericName: "已审核西药",
      nedlCode: "APP-001",
      reviewStatus: "APPROVED",
    });
    catalog.drugs[0]!.reviewStatus = "REJECTED";
    const mixed = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "SYN-001",
      catalog,
    });
    expect(mixed.items.some((item) => item.code === "SYN-001")).toBe(false);
    const approvedHit = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "APP-001",
      catalog,
    });
    expect(approvedHit.state).toBe("ready");
    expect(approvedHit.items[0]?.code).toBe("APP-001");
  });

  it("keeps keyword search when embedding fails and never embeds patient-like queries", async () => {
    const catalog = await stagedThenPublished();
    const seen: string[] = [];
    const throwing: KnowledgeEmbeddingProvider = {
      providerId: "throwing",
      model: "broken",
      dimension: 2,
      isSyntheticTestOnly: false,
      embed: async (texts) => {
        seen.push(...texts);
        throw new Error("provider down");
      },
    };
    const degraded = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "合成示范西药",
      catalog,
      embeddingProvider: throwing,
    });
    expect(degraded.state).toBe("ready");
    expect(degraded.retrievalMode).toBe("KEYWORD_ONLY");
    expect(degraded.items[0]?.code).toBe("SYN-001");

    seen.length = 0;
    const recording: KnowledgeEmbeddingProvider = {
      providerId: "recording",
      model: "probe",
      dimension: 2,
      isSyntheticTestOnly: false,
      embed: async (texts) => {
        seen.push(...texts);
        return texts.map(() => [1, 0]);
      },
    };
    const pii = await searchClinicPublishedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      query: "张三 13800138000",
      catalog,
      embeddingProvider: recording,
    });
    expect(seen).not.toContain("张三 13800138000");
    expect(seen.some((text) => /13800138000|张三/.test(text))).toBe(false);
    expect(pii.retrievalMode).toBe("KEYWORD_ONLY");
    expect(pii.items).toEqual([]);
  });
});
