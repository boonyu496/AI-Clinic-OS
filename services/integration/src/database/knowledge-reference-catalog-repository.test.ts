import { describe, expect, it, vi } from "vitest";
import {
  PostgresKnowledgeReferenceCatalogRepository,
  insertKnowledgeAuditSql,
  insertKnowledgeDrugSql,
  insertKnowledgeReleaseSql,
  listKnowledgeDrugsSql,
  listKnowledgeReleaseContentSql,
} from "./knowledge-reference-catalog-repository.js";

describe("PostgresKnowledgeReferenceCatalogRepository", () => {
  it("scopes release, drug, and audit SQL by tenant and clinic", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
    });

    await repository.listReleaseContent({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    await repository.listDrugs({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: "rel-1",
    });
    await repository.saveStagedRelease({
      release: {
        id: "rel-1",
        tenantId: "ten_a",
        clinicId: "cli_a",
        datasetId: "nedl-2026-synthetic",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "合成基本药物目录夹具",
        publisher: "AI Clinic OS synthetic NEDL fixture",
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
          id: "drug-1",
          releaseId: "rel-1",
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
        id: "aud-1",
        tenantId: "ten_a",
        clinicId: "cli_a",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: "rel-1",
        actorId: "importer@host",
        actorRole: "PLATFORM_ADMIN",
        correlationId: "corr-wp21",
        datasetId: "nedl-2026-synthetic",
        contentSha256: "a".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-17T00:00:00.000Z",
      },
    });

    expect(query.mock.calls[0]?.[0]).toBe(listKnowledgeReleaseContentSql);
    expect(query.mock.calls[0]?.[1]).toEqual(["ten_a", "cli_a"]);
    expect(query.mock.calls[1]?.[0]).toBe(listKnowledgeDrugsSql);
    expect(query.mock.calls[1]?.[1]).toEqual(["ten_a", "cli_a", "rel-1"]);
    expect(query.mock.calls[2]?.[0]).toBe(insertKnowledgeReleaseSql);
    expect(query.mock.calls[2]?.[1]?.slice(0, 3)).toEqual([
      "rel-1",
      "ten_a",
      "cli_a",
    ]);
    expect(query.mock.calls[2]?.[1]).toContain("STAGED");
    expect(query.mock.calls[2]?.[1]).toContain("DRAFT");
    expect(query.mock.calls[3]?.[0]).toBe(insertKnowledgeDrugSql);
    expect(query.mock.calls[3]?.[1]?.slice(2, 5)).toEqual([
      "ten_a",
      "cli_a",
      "WESTERN",
    ]);
    expect(query.mock.calls[4]?.[0]).toBe(insertKnowledgeAuditSql);
    expect(insertKnowledgeReleaseSql).toContain("tenant_id");
    expect(insertKnowledgeReleaseSql).toContain("clinic_id");
  });
});
