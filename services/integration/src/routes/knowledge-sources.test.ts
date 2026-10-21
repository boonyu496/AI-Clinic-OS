import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InMemoryKnowledgeSourceCatalogRepository,
  seededSynthKnowledgeSource,
} from "../adapters/construction/in-memory-knowledge-source-catalog-repository.js";
import { buildApp } from "../app.js";
import { knowledgeSourceCatalogCopy } from "../domain/knowledge-source-catalog.js";
import {
  evaluatePlatformKnowledgeSourceCatalog,
  platformKnowledgeSourceCopy,
  type PlatformKnowledgeSourceCatalogView,
  type PlatformKnowledgeSourceVersion,
} from "../domain/platform-knowledge-source.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type {
  PlatformKnowledgeSourceCatalogReadInput,
  PlatformKnowledgeSourceCatalogReadResult,
  PlatformKnowledgeSourceCatalogRepository,
} from "../ports/platform-knowledge-source-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "knowledge-1",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  scope = { tenantId: "tenant-a", clinicId: "clinic-a" },
): PrincipalResolver {
  return {
    resolve: vi.fn().mockResolvedValue({
      id: `${role.toLowerCase()}-1`,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : [],
    }),
  };
}

/** Assumed FIRST_PARTY unit fixture — not a real license or publication claim. */
function platformVersion(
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
    contentSha256: "a".repeat(64),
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

class FakePlatformKnowledgeSourceCatalogRepository implements PlatformKnowledgeSourceCatalogRepository {
  constructor(
    private readonly impl: (
      input: PlatformKnowledgeSourceCatalogReadInput,
    ) => Promise<PlatformKnowledgeSourceCatalogReadResult>,
  ) {}

  listCatalog(
    input: PlatformKnowledgeSourceCatalogReadInput,
  ): Promise<PlatformKnowledgeSourceCatalogReadResult> {
    return this.impl(input);
  }
}

function readyPlatformRepo(
  records: PlatformKnowledgeSourceVersion[] = [platformVersion()],
): PlatformKnowledgeSourceCatalogRepository {
  return new FakePlatformKnowledgeSourceCatalogRepository(async () => ({
    ok: true,
    view: evaluatePlatformKnowledgeSourceCatalog(
      records,
      new Date("2026-10-21T00:00:00.000Z"),
    ),
  }));
}

function unavailablePlatformRepo(): PlatformKnowledgeSourceCatalogRepository {
  return new FakePlatformKnowledgeSourceCatalogRepository(async () => ({
    ok: false,
    reason: "unavailable",
    view: {
      state: "unavailable",
      sources: [],
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_UNAVAILABLE",
        message: platformKnowledgeSourceCopy.unavailable,
      },
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    } satisfies PlatformKnowledgeSourceCatalogView,
  }));
}

describe("knowledge source catalog API", () => {
  it("lets a doctor read provenance or an explicit not-configured abstention", async () => {
    const empty = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository:
        new InMemoryKnowledgeSourceCatalogRepository(),
    });
    apps.push(empty);
    const emptyResponse = await empty.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(emptyResponse.statusCode).toBe(200);
    expect(emptyResponse.json().data).toMatchObject({
      state: "not-configured",
      sources: [],
      abstention: {
        code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: knowledgeSourceCatalogCopy.notConfigured,
      },
      isPatientRecord: false,
    });
    expect(emptyResponse.json().data.platformSources).toMatchObject({
      state: "unavailable",
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    });

    const seeded = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(seeded);
    const ready = await seeded.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().data.state).toBe("ready");
    expect(ready.json().data.sources[0]).toMatchObject({
      publisher: "AI Clinic OS first-party synthetic leaflet pack",
      archiveReference: "synth-leaflet-amox-v1",
      isPatientRecord: false,
    });
    expect(ready.json().data.sources[0].tenantId).toBeUndefined();
  });

  it("lets a nurse read and forbids clinic admin from using the clinical catalog as a workaround", async () => {
    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(nurseApp);
    const nurse = await nurseApp.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(nurse.statusCode).toBe(200);

    const adminApp = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
    });
    apps.push(adminApp);
    const admin = await adminApp.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(admin.statusCode).toBe(403);
    expect(admin.json().error.code).toBe("KNOWLEDGE_SOURCE_ACCESS_FORBIDDEN");
  });

  it("returns an unavailable abstention instead of inventing sources when the catalog is not wired", async () => {
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.state).toBe("unavailable");
    expect(response.json().data.abstention.code).toBe(
      "KNOWLEDGE_SOURCE_UNAVAILABLE",
    );
    expect(response.json().data.platformSources.state).toBe("unavailable");
  });

  it("adds platformSources without replacing clinic state/sources and keeps private clinic scope", async () => {
    const clinicRepo = seededSynthKnowledgeSource();
    clinicRepo.seed({
      id: "src-other-clinic",
      tenantId: "tenant-b",
      clinicId: "clinic-b",
      knowledgeDomain: "KB-INTERNAL",
      sourceKind: "INTERNAL",
      title: "他诊所私有笔记",
      publisher: "clinic-b",
      version: "v1",
      publicationDate: "2026-09-08",
      effectiveDate: "2026-09-08",
      expiryDate: null,
      applicability: "仅本诊所",
      licenseKind: "FIRST_PARTY_LICENSED",
      sourceUrl: null,
      archiveReference: "private-b",
      chapter: null,
      pageOrParagraph: null,
      reviewer: "doctor-b",
      reviewedAt: "2026-09-08T00:00:00Z",
      licenseReference: "clinic-b-license",
      documentStatus: "PUBLISHED",
      checksum: "b".repeat(64),
      isPatientRecord: false,
    });

    const reads: PlatformKnowledgeSourceCatalogReadInput[] = [];
    const platformRepo = new FakePlatformKnowledgeSourceCatalogRepository(
      async (input) => {
        reads.push(input);
        return {
          ok: true,
          view: evaluatePlatformKnowledgeSourceCatalog(
            [platformVersion()],
            new Date("2026-10-21T00:00:00.000Z"),
          ),
        };
      },
    );

    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository: clinicRepo,
      platformKnowledgeSourceCatalogRepository: platformRepo,
      now: () => new Date("2026-10-21T00:00:00.000Z"),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json().data;
    expect(body.state).toBe("ready");
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0].title).toBe("合成阿莫西林说明书摘要");
    expect(
      body.sources.some((item: { title: string }) =>
        item.title.includes("他诊所"),
      ),
    ).toBe(false);
    expect(body.platformSources).toMatchObject({
      state: "ready",
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    });
    expect(body.platformSources.sources[0]).toMatchObject({
      sourceKind: "PHARMACOPOEIA",
      versionId: "ver-pharmacopoeia-1",
      versionLabel: "aci0479-assumed-v1",
    });
    expect(body.platformSources.sources[0].licenseReference).toBeUndefined();
    expect(reads).toEqual([
      expect.objectContaining({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        actorId: "doctor-1",
      }),
    ]);
  });

  it("two authorized clinics receive the same platform version id", async () => {
    const platformRepo = readyPlatformRepo();
    const clinicA = buildApp({
      principalResolver: principal("DOCTOR", {
        tenantId: "tenant-a",
        clinicId: "clinic-a",
      }),
      knowledgeSourceCatalogRepository:
        new InMemoryKnowledgeSourceCatalogRepository(),
      platformKnowledgeSourceCatalogRepository: platformRepo,
      now: () => new Date("2026-10-21T00:00:00.000Z"),
    });
    const clinicB = buildApp({
      principalResolver: principal("DOCTOR", {
        tenantId: "tenant-b",
        clinicId: "clinic-b",
      }),
      knowledgeSourceCatalogRepository:
        new InMemoryKnowledgeSourceCatalogRepository(),
      platformKnowledgeSourceCatalogRepository: platformRepo,
      now: () => new Date("2026-10-21T00:00:00.000Z"),
    });
    apps.push(clinicA, clinicB);

    const a = await clinicA.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    const b = await clinicB.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers: {
        "x-tenant-id": "tenant-b",
        "x-clinic-id": "clinic-b",
      },
    });
    expect(a.json().data.platformSources.sources[0].versionId).toBe(
      b.json().data.platformSources.sources[0].versionId,
    );
  });

  it("keeps clinic ready path when platform audit/capability is unavailable", async () => {
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository: seededSynthKnowledgeSource(),
      platformKnowledgeSourceCatalogRepository: unavailablePlatformRepo(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.state).toBe("ready");
    expect(response.json().data.sources).toHaveLength(1);
    expect(response.json().data.platformSources).toMatchObject({
      state: "unavailable",
      sources: [],
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_UNAVAILABLE",
      },
    });
  });

  it("does not invent ready platformSources for clinic-only license metadata", async () => {
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      knowledgeSourceCatalogRepository:
        new InMemoryKnowledgeSourceCatalogRepository(),
      platformKnowledgeSourceCatalogRepository: readyPlatformRepo([
        platformVersion({ licenseScope: "CLINIC_ONLY" }),
      ]),
      now: () => new Date("2026-10-21T00:00:00.000Z"),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/knowledge/sources",
      headers,
    });
    expect(response.json().data.platformSources.state).toBe("insufficient");
    expect(response.json().data.platformSources.sources).toEqual([]);
  });
});
