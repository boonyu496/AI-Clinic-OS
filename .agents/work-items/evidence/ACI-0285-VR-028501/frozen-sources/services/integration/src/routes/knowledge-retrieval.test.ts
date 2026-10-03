import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { InMemoryKnowledgeRetrievalChunkRepository } from "../adapters/construction/in-memory-knowledge-retrieval-chunk-repository.js";
import { DeterministicKnowledgeEmbeddingProvider } from "../adapters/knowledge/deterministic-knowledge-embedding-provider.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "ten_a",
  "x-clinic-id": "cli_a",
  "x-correlation-id": "knowledge-search-1",
};
const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  id = `${role.toLowerCase()}-1`,
): PrincipalResolver {
  const scope = { tenantId: "ten_a", clinicId: "cli_a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : [],
    }),
  };
}

async function publishedRepo() {
  const repository = new InMemoryKnowledgeReferenceCatalogRepository();
  await repository.saveStagedRelease({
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
  const app = buildApp({
    principalResolver: principal("DOCTOR"),
    knowledgeReferenceCatalogRepository: repository,
  });
  apps.push(app);
  await app.inject({
    method: "POST",
    url: `/v1/knowledge/releases/${RELEASE_ID}/review`,
    headers,
    payload: {
      decision: "APPROVE",
      auditId: "bbbbbbbb-2222-4222-8222-222222222222",
    },
  });
  await app.inject({
    method: "POST",
    url: `/v1/knowledge/releases/${RELEASE_ID}/publish`,
    headers,
    payload: { auditId: "dddddddd-4444-4444-8444-444444444444" },
  });
  return { repository, app };
}

describe("knowledge retrieval API", () => {
  it("returns an evidence pack for a qualified doctor and denies a nurse", async () => {
    const { app } = await publishedRepo();
    const found = await app.inject({
      method: "POST",
      url: "/v1/knowledge/search",
      headers,
      payload: { query: "合成示范西药" },
    });
    expect(found.statusCode).toBe(200);
    expect(found.json().data).toMatchObject({
      state: "ready",
      isL4: false,
      assistanceOnly: true,
      isPatientRecord: false,
    });
    expect(found.json().data.items[0]).toMatchObject({
      code: "SYN-001",
      isL4Candidate: false,
    });

    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeReferenceCatalogRepository:
        new InMemoryKnowledgeReferenceCatalogRepository(),
    });
    apps.push(nurseApp);
    const denied = await nurseApp.inject({
      method: "POST",
      url: "/v1/knowledge/search",
      headers,
      payload: { query: "合成示范西药" },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe(
      "KNOWLEDGE_RETRIEVAL_ACCESS_FORBIDDEN",
    );
  });

  it("abstains when the clinic has no published knowledge and stays 503 without a store", async () => {
    const emptyApp = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository:
        new InMemoryKnowledgeReferenceCatalogRepository(),
    });
    apps.push(emptyApp);
    const empty = await emptyApp.inject({
      method: "POST",
      url: "/v1/knowledge/search",
      headers,
      payload: { query: "合成示范西药" },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().data.abstention.code).toBe("EMPTY_PUBLISHED_KNOWLEDGE");
    expect(empty.json().data.isL4).toBe(false);

    const unconfigured = buildApp({
      principalResolver: principal("DOCTOR"),
    });
    apps.push(unconfigured);
    const missing = await unconfigured.inject({
      method: "POST",
      url: "/v1/knowledge/search",
      headers,
      payload: { query: "合成示范西药" },
    });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().error.code).toBe(
      "KNOWLEDGE_RETRIEVAL_STORE_UNCONFIGURED",
    );
  });

  it("indexes synthetic embeddings without exposing an L4 route", async () => {
    const { repository } = await publishedRepo();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeReferenceCatalogRepository: repository,
      knowledgeRetrievalChunkRepository:
        new InMemoryKnowledgeRetrievalChunkRepository(),
      knowledgeEmbeddingProvider: new DeterministicKnowledgeEmbeddingProvider(),
    });
    apps.push(app);
    const indexed = await app.inject({
      method: "POST",
      url: "/v1/knowledge/retrieval/index",
      headers,
    });
    expect(indexed.statusCode).toBe(200);
    expect(indexed.json().data).toEqual({
      indexed: 1,
      isPatientRecord: false,
      isL4: false,
    });
    const searched = await app.inject({
      method: "POST",
      url: "/v1/knowledge/search",
      headers,
      payload: { query: "合成示范西药" },
    });
    expect(searched.json().data.retrievalMode).toBe("HYBRID");
    const l4 = await app.inject({
      method: "POST",
      url: "/v1/medication-candidates",
      headers,
      payload: {},
    });
    expect(l4.statusCode).toBe(404);
  });
});
