import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  importWesternKnowledgeMergedFile,
  importWesternLicensedKnowledge,
  importWesternOfficialIdentity,
  type MergedWesternKnowledgePayload,
} from "./knowledge-western-import-entry.js";
import { revokeClinicKnowledgeRelease } from "./knowledge-review-entry.js";
import {
  evaluateWesternLicensedImportGate,
  parseWesternLicensedAllowlist,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeLicensedGeneratedBy,
  westernKnowledgeOfficialGeneratedBy,
} from "./knowledge-western-ingestion.js";

const RELEASE_ID = "02420000-0242-4242-8242-000000000001";
const AUDIT_ID = "02420000-0242-4242-8242-0000000000a1";
const REVOKE_AUDIT = "02420000-0242-4242-8242-0000000000a2";

const productionAllowlistResult = parseWesternLicensedAllowlist(
  JSON.parse(
    readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../../tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json",
      ),
      "utf8",
    ),
  ) as unknown,
);
if (!productionAllowlistResult.ok) {
  throw new Error(productionAllowlistResult.message);
}
const productionAllowlist = productionAllowlistResult.allowlist;

function licensedPayload(
  overrides: Partial<MergedWesternKnowledgePayload> = {},
): MergedWesternKnowledgePayload {
  return {
    datasetId: "clinic-licensed-western",
    sourceKind: "INTERNAL",
    licenseKind: "FIRST_PARTY_LICENSED",
    generatedBy: westernKnowledgeLicensedGeneratedBy,
    isPatientRecord: false,
    sourceUrl: "https://license.example/clinic-pack",
    versionLabel: "pack-v1",
    extractSha256: "b".repeat(64),
    allowedUse: "clinic-scoped-structured-fields",
    items: [
      {
        genericName: "许可路径软件探针",
        approvalNumber: "国药准字H02420001",
        dosageForm: "片剂",
        strength: "0.25g",
        manufacturer: "LICENSED_PACK_TEST_ONLY",
        drugType: "WESTERN",
        dataSource: "LICENSED_STRUCTURED_FIELDS",
      },
    ],
    ...overrides,
  };
}

const constructionPackResult = parseWesternLicensedAllowlist({
  schemaVersion: "wp21-licensed-v1",
  allowedTenantIds: ["ten_a"],
  allowedClinicIds: ["cli_a", "cli_b"],
  allowedActorIds: ["importer@host"],
  allowedDatasetId: "clinic-licensed-western",
  licensePack: {
    sourceUrl: "https://license.example/clinic-pack",
    versionLabel: "pack-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    allowedUse: "clinic-scoped-structured-fields",
    contentSha256: "b".repeat(64),
  },
  productLinks: [
    {
      genericName: "许可路径软件探针",
      approvalNumber: "国药准字H02420001",
      dosageForm: "片剂",
      strength: "0.25g",
      manufacturer: "LICENSED_PACK_TEST_ONLY",
    },
  ],
});
if (!constructionPackResult.ok) {
  throw new Error(constructionPackResult.message);
}
const testPackAllowlist = constructionPackResult.allowlist;

describe("evaluateWesternLicensedImportGate", () => {
  it("fails closed when the committed allowlist has no license pack", () => {
    const result = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload(),
      allowlist: productionAllowlist,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
    });
  });

  it("rejects synthetic or official identity masquerading as licensed", () => {
    const synthetic = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload({
        sourceKind: "SYNTHETIC_TEST_ONLY",
        licenseKind: "SYNTHETIC_TEST_ONLY",
      }),
      allowlist: testPackAllowlist,
    });
    expect(synthetic).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });

    const official = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload({
        sourceKind: "OFFICIAL",
        licenseKind: "OFFICIAL_PUBLIC_NOTICE",
        generatedBy: westernKnowledgeOfficialGeneratedBy,
      }),
      allowlist: testPackAllowlist,
    });
    expect(official).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
  });

  it("rejects copyrighted prose and drugs missing from the license pack", () => {
    const prose = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload({
        items: [
          {
            genericName: "许可路径软件探针",
            approvalNumber: "国药准字H02420001",
            dosageForm: "片剂",
            strength: "0.25g",
            manufacturer: "LICENSED_PACK_TEST_ONLY",
            drugType: "WESTERN",
            dataSource: "LICENSED_STRUCTURED_FIELDS",
            indications: "不得复制说明书正文",
          },
        ],
      }),
      allowlist: testPackAllowlist,
    });
    expect(prose).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
    });

    const unknownDrug = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload({
        items: [
          {
            genericName: "阿莫西林",
            approvalNumber: "国药准字H00000001",
            drugType: "WESTERN",
            dataSource: "LICENSED_STRUCTURED_FIELDS",
          },
        ],
      }),
      allowlist: testPackAllowlist,
    });
    expect(unknownDrug).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
  });

  it("accepts identity-only rows that match an explicit test license pack", () => {
    const result = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload(),
      allowlist: testPackAllowlist,
    });
    expect(result).toEqual({ ok: true });
  });
});

describe("importWesternLicensedKnowledge", () => {
  it("does not persist when the owner license pack is absent", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternLicensedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-19T06:20:00.000Z",
      payload: licensedPayload(),
      repository,
      licensedAllowlist: productionAllowlist,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
    });
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
  });

  it("fails closed when the importer is not given a parsed allowlist", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternLicensedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-19T06:20:00.000Z",
      payload: licensedPayload(),
      repository,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
    });
    expect(repository.releases).toEqual([]);
  });

  it("stages DRAFT rows from the same parsed construction pack through the actual importer", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternLicensedKnowledge({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-19T06:20:00.000Z",
      payload: licensedPayload(),
      repository,
      licensedAllowlist: testPackAllowlist,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release).toMatchObject({
      status: "STAGED",
      reviewStatus: "DRAFT",
      licenseKind: "FIRST_PARTY_LICENSED",
    });
    expect(repository.drugs).toHaveLength(1);
    expect(repository.drugs[0]).toMatchObject({
      genericName: "许可路径软件探针",
      approvalNumber: "国药准字H02420001",
      reviewStatus: "DRAFT",
    });
  });

  it("stages DRAFT rows through the merged-file entry with the same parsed pack", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternKnowledgeMergedFile({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-19T06:20:00.000Z",
      payloadPath: "licensed-pack.json",
      readFile: async () => JSON.stringify(licensedPayload()),
      repository,
      licensedAllowlist: testPackAllowlist,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewStatus).toBe("DRAFT");
  });

  it("keeps the official identity entry closed to licensed payloads", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternOfficialIdentity({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-19T06:20:00.000Z",
      payload: licensedPayload(),
      repository,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
  });
});

describe("revokeClinicKnowledgeRelease original-key replay", () => {
  async function seedActive(
    repository: InMemoryKnowledgeReferenceCatalogRepository,
  ) {
    await repository.saveStagedRelease({
      release: {
        id: RELEASE_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "clinic-licensed-western",
        sourceKind: "INTERNAL",
        title: "许可路径软件探针",
        publisher: "clinic-licensed",
        versionLabel: "pack-v1",
        licenseKind: "FIRST_PARTY_LICENSED",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "b".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer@host",
        importedAt: "2026-09-19T00:00:00.000Z",
        isPatientRecord: false,
      },
      drugs: [
        {
          id: "02420000-0242-4242-8242-000000000041",
          releaseId: RELEASE_ID,
          tenantId: "ten_a",
          clinicId: "cli_a",
          drugType: "WESTERN",
          genericName: "许可路径软件探针",
          pinyin: null,
          aliases: null,
          approvalNumber: "国药准字H02420001",
          atcCode: null,
          nedlCode: null,
          dosageForm: "片剂",
          strength: "0.25g",
          manufacturer: "LICENSED_PACK_TEST_ONLY",
          dataSource: "LICENSED_STRUCTURED_FIELDS",
          reviewStatus: "DRAFT",
          isPatientRecord: false,
        },
      ],
      audit: {
        id: AUDIT_ID,
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: RELEASE_ID,
        actorId: "importer@host",
        actorRole: westernKnowledgeFixtureImporterRole,
        correlationId: "corr-aci-0242",
        datasetId: "clinic-licensed-western",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-19T00:00:00.000Z",
      },
    });
    const index = repository.releases.findIndex((row) => row.id === RELEASE_ID);
    repository.releases[index] = {
      ...repository.releases[index]!,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-19T00:05:00.000Z",
    };
  }

  it("replays the original auditId after success without writing a second audit", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedActive(repository);
    const first = await revokeClinicKnowledgeRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: REVOKE_AUDIT,
      revokedAt: "2026-09-19T06:30:00.000Z",
      repository,
    });
    expect(first.ok).toBe(true);
    const replay = await revokeClinicKnowledgeRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242-retry",
      releaseId: RELEASE_ID,
      auditId: REVOKE_AUDIT,
      revokedAt: "2026-09-19T06:31:00.000Z",
      repository,
    });
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.release.status).toBe("REVOKED");
    expect(
      repository.audits.filter(
        (row) =>
          row.id === REVOKE_AUDIT &&
          row.eventType === "KNOWLEDGE_RELEASE_REVOKED",
      ),
    ).toHaveLength(1);
    expect(
      repository.audits.filter(
        (row) => row.eventType === "KNOWLEDGE_RELEASE_REVOKE_FAILED",
      ),
    ).toHaveLength(0);
  });

  it("returns 409 semantics when the same auditId is bound to a different operation", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedActive(repository);
    const conflict = await revokeClinicKnowledgeRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      revokedAt: "2026-09-19T06:30:00.000Z",
      repository,
    });
    expect(conflict).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_ID_CONFLICT",
    });
    expect(repository.releases[0]?.status).toBe("ACTIVE");
    expect(repository.audits.filter((row) => row.id === AUDIT_ID)).toHaveLength(
      1,
    );
  });

  it("converges after a lost COMMIT ack when the original auditId is replayed", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    await seedActive(repository);
    repository.failNextCommitAck = true;
    const first = await revokeClinicKnowledgeRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      releaseId: RELEASE_ID,
      auditId: REVOKE_AUDIT,
      revokedAt: "2026-09-19T06:30:00.000Z",
      repository,
    });
    expect(first.ok).toBe(true);
    const replay = await revokeClinicKnowledgeRelease({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242-retry",
      releaseId: RELEASE_ID,
      auditId: REVOKE_AUDIT,
      revokedAt: "2026-09-19T06:31:00.000Z",
      repository,
    });
    expect(replay.ok).toBe(true);
    expect(
      repository.audits.filter(
        (row) =>
          row.id === REVOKE_AUDIT &&
          row.eventType === "KNOWLEDGE_RELEASE_REVOKED",
      ),
    ).toHaveLength(1);
  });
});
