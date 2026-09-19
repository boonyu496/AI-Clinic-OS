import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  importWesternLicensedKnowledge,
  importWesternOfficialIdentity,
  type MergedWesternKnowledgePayload,
} from "./knowledge-western-import-entry.js";
import {
  evaluateWesternLicensedImportGate,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeLicensedGeneratedBy,
  westernKnowledgeOfficialGeneratedBy,
  type WesternLicensedAllowlist,
} from "./knowledge-western-ingestion.js";

const RELEASE_ID = "02420000-0242-4242-8242-000000000001";
const AUDIT_ID = "02420000-0242-4242-8242-0000000000a1";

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

const testPackAllowlist: WesternLicensedAllowlist = {
  tenantIds: ["ten_a"],
  clinicIds: ["cli_a", "cli_b"],
  actorIds: ["importer@host"],
  datasetId: "clinic-licensed-western",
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
};

describe("evaluateWesternLicensedImportGate", () => {
  it("fails closed when the committed allowlist has no license pack", () => {
    const result = evaluateWesternLicensedImportGate({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      payload: licensedPayload(),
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
    });
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LICENSE_PACK_REQUIRED",
    });
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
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
