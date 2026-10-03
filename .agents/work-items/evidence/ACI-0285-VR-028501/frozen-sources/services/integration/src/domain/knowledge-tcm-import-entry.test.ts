import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  importTcmKnowledgeFixtures,
  resolveTcmKnowledgeImportAuthority,
} from "./knowledge-tcm-import-entry.js";
import {
  stableTcmSourceIdentityId,
  tcmKnowledgeGeneratedBy,
  tcmKnowledgeRowId,
  tcmKnowledgeSyntheticClassicText,
} from "./knowledge-tcm-ingestion.js";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const AUDIT_ID = "bbbbbbbb-2222-4222-8222-222222222222";

function catalogPayload() {
  return {
    datasetId: "tcm-2026-synthetic",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    reviewStatus: "DRAFT",
    releaseStatus: "STAGED",
    persistStatus: "NOT_PERSISTED",
    generatedBy: tcmKnowledgeGeneratedBy,
    isPatientRecord: false,
    herbs: [
      {
        sourceIdentityId: stableTcmSourceIdentityId("herb", "HERB-001"),
        herbCode: "HERB-001",
        genericName: "合成示范饮片",
        pinyin: "hechengshifanyinpian",
        tcmCategory: "解表药",
        tcmNature: "温",
        tcmFlavor: ["辛"],
        tcmMeridians: ["肺"],
        tcmToxicity: "无毒",
        dataSource: "TCM_DB_SYNTHETIC",
        reviewStatus: "DRAFT",
        licenseKind: "SYNTHETIC_TEST_ONLY",
      },
    ],
    formulas: [
      {
        sourceIdentityId: stableTcmSourceIdentityId("formula", "FORM-001"),
        formulaCode: "FORM-001",
        formulaName: "合成示范方",
        formulaPinyin: "hechengshifanfang",
        sourceType: "CLASSIC",
        sourceBook: "合成示范典籍",
        composition: [{ herbCode: "HERB-001", role: "JUN" }],
      },
    ],
    classicTexts: [
      {
        sourceIdentityId: stableTcmSourceIdentityId("classic", "TEXT-001"),
        textCode: "TEXT-001",
        bookTitle: "合成示范内经",
        bookAuthor: "SYNTHETIC",
        bookDynasty: "合成",
        chapterTitle: "合成示范篇",
        chapterNumber: 1,
        contentLayer: "CLASSIC_ORIGINAL",
        originalText: tcmKnowledgeSyntheticClassicText,
      },
    ],
    diagnosisCodes: [
      {
        sourceIdentityId: stableTcmSourceIdentityId("dx", "DX-001"),
        code: "DX-001",
        display: "合成示范病",
        codeType: "DISEASE",
        codeSystem: "urn:ai-clinic:synthetic-gbt-15657:test",
        categoryLevel: 1,
      },
    ],
    acupoints: [
      {
        sourceIdentityId: stableTcmSourceIdentityId("acupoint", "AP-001"),
        code: "AP-001",
        chineseName: "合成示范穴",
        pinyin: "hechengshifanxue",
        meridianCode: "SYN",
        meridianName: "合成经",
      },
    ],
  };
}

describe("importTcmKnowledgeFixtures", () => {
  it("stages catalog TCM rows as DRAFT without a success path for forged herbs", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload: catalogPayload(),
      repository,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.reviewStatus).toBe("DRAFT");
    expect(result.release.status).toBe("STAGED");
    expect(result.herbs[0]?.nedlCode).toBe("HERB-001");
    expect(result.herbs[0]?.id).toBe(
      tcmKnowledgeRowId({
        tenantId: "ten_a",
        clinicId: "cli_a",
        releaseId: RELEASE_ID,
        kind: "herb",
        code: "HERB-001",
      }),
    );
    expect(repository.formulas).toHaveLength(1);
    expect(repository.classicTexts[0]?.originalText).toBe(
      tcmKnowledgeSyntheticClassicText,
    );
    expect(repository.audits[0]?.eventType).toBe("KNOWLEDGE_RELEASE_IMPORTED");
  });

  it("refuses an unlisted herb and does not write a success audit", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = catalogPayload();
    payload.herbs[0] = {
      ...payload.herbs[0]!,
      herbCode: "HERB-FORGED",
      sourceIdentityId: stableTcmSourceIdentityId("herb", "HERB-FORGED"),
    };
    const result = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload,
      repository,
    });
    expect(result.ok).toBe(false);
    expect(repository.herbs).toHaveLength(0);
    expect(repository.releases).toHaveLength(0);
    expect(repository.audits[0]?.eventType).toBe(
      "KNOWLEDGE_RELEASE_IMPORT_FAILED",
    );
  });

  it("refuses classic prose that is not the synthetic marker", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = catalogPayload();
    payload.classicTexts[0] = {
      ...payload.classicTexts[0]!,
      originalText: "昔在黄帝，生而神灵。",
    };
    const result = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload,
      repository,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN");
    expect(repository.classicTexts).toHaveLength(0);
  });

  it("refuses a formula that names an herb not in the same payload", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = catalogPayload();
    payload.herbs = [];
    const result = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload,
      repository,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    expect(repository.formulas).toHaveLength(0);
    expect(repository.releases).toHaveLength(0);
  });

  it("refuses an empty TCM release", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = catalogPayload();
    payload.herbs = [];
    payload.formulas = [];
    payload.classicTexts = [];
    payload.diagnosisCodes = [];
    payload.acupoints = [];
    const result = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload,
      repository,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_EMPTY_RELEASE");
    expect(repository.releases).toHaveLength(0);
  });

  it("assigns different persist row IDs for the same herb code in two clinics", async () => {
    const first = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22-a",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payload: catalogPayload(),
      repository: new InMemoryKnowledgeReferenceCatalogRepository(),
    });
    const second = await importTcmKnowledgeFixtures({
      tenantId: "ten_a",
      clinicId: "cli_b",
      actorId: "importer@host",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
      correlationId: "corr-wp22-b",
      releaseId: "cccccccc-3333-4333-8333-333333333333",
      auditId: "dddddddd-4444-4444-8444-444444444444",
      importedAt: "2026-09-17T00:00:00.000Z",
      payload: catalogPayload(),
      repository: new InMemoryKnowledgeReferenceCatalogRepository(),
    });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.herbs[0]?.nedlCode).toBe(second.herbs[0]?.nedlCode);
    expect(first.herbs[0]?.id).not.toBe(second.herbs[0]?.id);
    expect(first.formulas[0]?.aliases).toEqual(["FORM-001"]);
  });
});

describe("resolveTcmKnowledgeImportAuthority", () => {
  it("requires allowlisted WP22 env identities", () => {
    expect(
      resolveTcmKnowledgeImportAuthority({
        env: {
          KNOWLEDGE_WP22_TENANT_ID: "ten_a",
          KNOWLEDGE_WP22_CLINIC_ID: "cli_a",
          KNOWLEDGE_WP22_ACTOR_ID: "importer@host",
        },
      }),
    ).toMatchObject({ ok: true, tenantId: "ten_a" });
    expect(
      resolveTcmKnowledgeImportAuthority({
        env: { KNOWLEDGE_WP22_TENANT_ID: "ten_other" },
      }).ok,
    ).toBe(false);
    expect(
      resolveTcmKnowledgeImportAuthority({
        env: {
          KNOWLEDGE_WP22_TENANT_ID: "ten_a",
          KNOWLEDGE_WP22_CLINIC_ID: "cli_a",
          KNOWLEDGE_WP22_ACTOR_ID: "importer@host",
        },
        claimedClinicId: "cli_other",
      }).ok,
    ).toBe(false);
  });
});
