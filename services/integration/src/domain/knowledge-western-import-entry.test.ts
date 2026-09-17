import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  importWesternKnowledgeFixtures,
  importWesternKnowledgeMergedFile,
  type MergedWesternKnowledgePayload,
} from "./knowledge-western-import-entry.js";
import {
  KnowledgeImportPersistError,
  stableWesternKnowledgeDrugId,
  westernKnowledgeDrugRowId,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeGeneratedBy,
  westernKnowledgeWp21Catalog,
  westernKnowledgeWp21ProductLinks,
} from "./knowledge-western-ingestion.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const ingestionRoot = path.join(repoRoot, "tools", "knowledge-ingestion");
const pythonScript = path.join(
  ingestionRoot,
  "scripts",
  "import_western_reference.py",
);

function pythonBin(): string {
  for (const command of ["python", "py", "python3"]) {
    const probe = spawnSync(command, ["--version"], { encoding: "utf8" });
    if (probe.status === 0) {
      return command;
    }
  }
  return "python";
}

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const RELEASE_ID_2 = "44444444-4444-4444-8444-444444444444";
const AUDIT_ID = "22222222-2222-4222-8222-222222222222";
const AUDIT_ID_2 = "33333333-3333-4333-8333-333333333333";
const SYN_001 = stableWesternKnowledgeDrugId("SYN-001");
const SYN_002 = stableWesternKnowledgeDrugId("SYN-002");

function persistRowId(
  nedlCode: string,
  clinicId = "cli_a",
  releaseId = RELEASE_ID,
): string {
  return westernKnowledgeDrugRowId({
    tenantId: "ten_a",
    clinicId,
    releaseId,
    nedlCode,
  });
}

function controlledItems(
  codes: string[] = westernKnowledgeWp21Catalog.map((row) => row.nedlCode),
): Array<Record<string, unknown>> {
  return westernKnowledgeWp21Catalog
    .filter((row) => codes.includes(row.nedlCode))
    .map((row) => ({ ...row }));
}

function mergedPayload(
  items: Array<Record<string, unknown>>,
): MergedWesternKnowledgePayload {
  return {
    datasetId: "nedl-2026-synthetic",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    reviewStatus: "DRAFT",
    releaseStatus: "STAGED",
    persistStatus: "NOT_PERSISTED",
    generatedBy: westernKnowledgeGeneratedBy,
    isPatientRecord: false,
    items,
  };
}

function importRequest(
  repository: InMemoryKnowledgeReferenceCatalogRepository,
  payload: MergedWesternKnowledgePayload,
  overrides: { releaseId?: string; auditId?: string } = {},
) {
  return {
    tenantId: "ten_a",
    clinicId: "cli_a",
    actorId: "importer@host",
    actorRole: westernKnowledgeFixtureImporterRole,
    correlationId: "corr-wp21",
    releaseId: overrides.releaseId ?? RELEASE_ID,
    auditId: overrides.auditId ?? AUDIT_ID,
    importedAt: "2026-09-17T00:00:00.000Z",
    payload,
    repository,
  };
}

describe("importWesternKnowledgeFixtures", () => {
  it("persists Python-merged synthetic fixtures as DRAFT/STAGED clinic rows", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-c1-"));
    const output = path.join(tempDir, "western.json");
    const completed = spawnSync(
      pythonBin(),
      [pythonScript, "--output", output],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(0);
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternKnowledgeMergedFile({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-wp21",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-17T00:00:00.000Z",
      payloadPath: output,
      readFile,
      repository,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewStatus).toBe("DRAFT");
    expect(result.drugs.every((row) => /^[0-9a-f-]{36}$/i.test(row.id))).toBe(
      true,
    );
    const persisted = await repository.listDrugs({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: RELEASE_ID,
    });
    expect(persisted).toHaveLength(2);
    expect(persisted.map((row) => row.id).sort()).toEqual(
      ["SYN-001", "SYN-002"].map((code) => persistRowId(code)).sort(),
    );
    expect(persisted.every((row) => row.id !== SYN_001)).toBe(true);
    expect(persisted.every((row) => row.reviewStatus === "DRAFT")).toBe(true);
    expect(persisted.every((row) => row.isPatientRecord === false)).toBe(true);
    expect(persisted.map((row) => row.genericName).sort()).toEqual([
      "合成示范中成药",
      "合成示范西药",
    ]);
    const audits = await repository.listAudits({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    expect(audits).toEqual([
      expect.objectContaining({
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        failureCode: null,
        rowCount: 2,
      }),
    ]);
  });

  it("does not persist herbs or ambiguous identity matches from the import entry", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const herb = await importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload([
          {
            id: "drug:nedl:SYN-H",
            genericName: "合成示范饮片",
            drugType: "TCM_HERB",
            dataSource: "NEDL_SYNTHETIC",
          },
        ]),
      ),
    );
    expect(herb).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
    });

    const ambiguous = await importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload([
          ...controlledItems(["SYN-001"]),
          {
            ...controlledItems(["SYN-001"])[0],
            sourceIdentityId: stableWesternKnowledgeDrugId("SYN-001b"),
            nedlCode: "SYN-001b",
            approvalNumber: "国药准字H11111111",
          },
        ]),
        { auditId: AUDIT_ID_2 },
      ),
    );
    expect(ambiguous).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
    });

    expect(
      await repository.listDrugs({
        tenantId: "ten_a",
        clinicId: "cli_a",
        releaseId: RELEASE_ID,
      }),
    ).toEqual([]);
    const audits = await repository.listAudits({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    expect(audits.map((audit) => audit.eventType)).toEqual([
      "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      "KNOWLEDGE_RELEASE_IMPORT_FAILED",
    ]);
    expect(audits.every((audit) => audit.releaseId === null)).toBe(true);
  });

  it("restores no half-batch after a mid-drug persist failure and records a failure audit", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextDrugId = persistRowId("SYN-002");
    const result = importWesternKnowledgeFixtures(
      importRequest(repository, mergedPayload(controlledItems())),
    );

    await expect(result).rejects.toBeInstanceOf(KnowledgeImportPersistError);
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
    expect(repository.audits).toEqual([
      expect.objectContaining({
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        failureCode: "KNOWLEDGE_ROW_INVALID",
      }),
    ]);
  });

  it("does not treat a rolled-back success write as imported when the success audit fails", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextSuccessAudit = true;
    const result = importWesternKnowledgeFixtures(
      importRequest(repository, mergedPayload(controlledItems(["SYN-001"]))),
    );

    await expect(result).rejects.toBeInstanceOf(KnowledgeImportPersistError);
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
    expect(repository.audits[0]).toMatchObject({
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      failureCode: "KNOWLEDGE_ROW_INVALID",
    });
  });

  it("maps duplicate content hashes to a failure audit without a second batch", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = mergedPayload(controlledItems(["SYN-001"]));
    const first = await importWesternKnowledgeFixtures(
      importRequest(repository, payload),
    );
    expect(first.ok).toBe(true);
    const second = await importWesternKnowledgeFixtures(
      importRequest(repository, payload, {
        releaseId: RELEASE_ID_2,
        auditId: AUDIT_ID_2,
      }),
    );
    expect(second).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_CONTENT_HASH_CONFLICT",
    });
    expect(repository.releases).toHaveLength(1);
    expect(repository.drugs).toHaveLength(1);
    expect(repository.audits.map((audit) => audit.eventType)).toEqual([
      "KNOWLEDGE_RELEASE_IMPORTED",
      "KNOWLEDGE_RELEASE_IMPORT_FAILED",
    ]);
  });

  it("rejects non-synthetic payloads and untrusted actor roles with zero rows", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const live = await importWesternKnowledgeFixtures(
      importRequest(repository, {
        datasetId: "unverified-live",
        sourceKind: "NMPA_PUBLIC_QUERY",
        licenseKind: "NMPA_PUBLIC_QUERY",
        persistStatus: "NOT_PERSISTED",
        items: [
          {
            id: SYN_001,
            genericName: "合成示范西药",
            drugType: "WESTERN",
            dataSource: "NEDL_SYNTHETIC",
          },
        ],
      }),
    );
    expect(live).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });

    const untrusted = await importWesternKnowledgeFixtures({
      ...importRequest(
        repository,
        mergedPayload([
          {
            sourceIdentityId: SYN_001,
            genericName: "合成示范西药",
            drugType: "WESTERN",
            nedlCode: "SYN-001",
            dataSource: "NEDL_SYNTHETIC",
          },
        ]),
        { auditId: AUDIT_ID_2 },
      ),
      actorRole: "PLATFORM_ADMIN",
    });
    expect(untrusted).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
    expect(repository.releases).toEqual([]);
  });

  it("keeps the committed WP-2.1 allowlist aligned with domain constants", async () => {
    const raw = JSON.parse(
      await readFile(
        path.join(ingestionRoot, "fixtures", "wp21-import-allowlist.json"),
        "utf8",
      ),
    ) as {
      allowedTenantIds: string[];
      allowedClinicIds: string[];
      allowedActorIds: string[];
      generatedBy: string;
      productLinks: Array<Record<string, string>>;
    };
    expect(raw.allowedTenantIds).toEqual(["ten_a"]);
    expect(raw.allowedClinicIds).toEqual(["cli_a", "cli_b"]);
    expect(raw.allowedActorIds).toEqual(["importer@host"]);
    expect(raw.generatedBy).toBe(westernKnowledgeGeneratedBy);
    expect(raw.productLinks).toEqual([...westernKnowledgeWp21ProductLinks]);
  });

  it("uses catalog UUID source identities that match the Python merger", async () => {
    expect(SYN_001).toBe("14a21d91-485b-531e-9988-5c37a0faa41b");
    expect(SYN_002).toBe("9b87ad87-27fd-50e4-870a-657146702897");
    expect(persistRowId("SYN-001")).not.toBe(SYN_001);
    expect(persistRowId("SYN-001", "cli_b")).not.toBe(persistRowId("SYN-001"));
  });

  it("assigns different persist row ids across clinics and releases for the same NEDL code", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const payload = mergedPayload(controlledItems(["SYN-001"]));
    const first = await importWesternKnowledgeFixtures(
      importRequest(repository, payload),
    );
    const secondClinic = await importWesternKnowledgeFixtures({
      ...importRequest(repository, payload, {
        releaseId: RELEASE_ID_2,
        auditId: AUDIT_ID_2,
      }),
      clinicId: "cli_b",
    });
    expect(first.ok).toBe(true);
    expect(secondClinic.ok).toBe(true);
    if (!first.ok || !secondClinic.ok) return;
    expect(first.drugs[0]?.id).toBe(persistRowId("SYN-001"));
    expect(secondClinic.drugs[0]?.id).toBe(
      persistRowId("SYN-001", "cli_b", RELEASE_ID_2),
    );
    expect(first.drugs[0]?.id).not.toBe(secondClinic.drugs[0]?.id);
    expect(first.drugs[0]?.nedlCode).toBe("SYN-001");
    expect(repository.drugs).toHaveLength(2);

    const laterReleaseId = "55555555-5555-4555-8555-555555555555";
    const laterAuditId = "66666666-6666-4666-8666-666666666666";
    const altered = await importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload([
          {
            sourceIdentityId: SYN_001,
            genericName: "合成示范西药",
            drugType: "WESTERN",
            nedlCode: "SYN-001",
            dosageForm: "片剂",
            strength: "0.5g",
            dataSource: "NEDL_NMPA_MERGED_FIXTURE",
            approvalNumber: "国药准字H00000000",
            manufacturer: "SYNTHETIC_TEST_ONLY",
            pinyin: "hechengshifanxiyao",
          },
        ]),
        { releaseId: laterReleaseId, auditId: laterAuditId },
      ),
    );
    expect(altered).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toHaveLength(2);
  });

  it("rejects missing NEDL identity, NMPA-only rows, and allowlist-spoofed actors", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const nmpaOnly = await importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            genericName: "合成示范西药",
            drugType: "WESTERN",
            dataSource: "NMPA_PUBLIC_QUERY_FIXTURE",
          },
        ]),
      ),
    );
    expect(nmpaOnly).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
    });

    const spoofedActor = await importWesternKnowledgeFixtures({
      ...importRequest(
        repository,
        mergedPayload([
          {
            sourceIdentityId: SYN_001,
            genericName: "合成示范西药",
            drugType: "WESTERN",
            nedlCode: "SYN-001",
            dataSource: "NEDL_SYNTHETIC",
          },
        ]),
        { auditId: AUDIT_ID_2 },
      ),
      actorId: "someone-else",
    });
    expect(spoofedActor).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
    expect(repository.releases).toEqual([]);
    expect(
      repository.audits.every((audit) => audit.actorId !== "someone-else"),
    ).toBe(true);
  });

  it("rejects forged fixture rows that are not in the controlled catalog", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const forged = await importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload([
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("SYN-FORGED"),
            genericName: "Forged arbitrary name",
            drugType: "WESTERN",
            nedlCode: "SYN-FORGED",
            dataSource: "NEDL_SYNTHETIC",
            approvalNumber: "FAKE",
          },
        ]),
      ),
    );
    expect(forged).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
    expect(repository.releases).toEqual([]);
    expect(
      repository.audits.every(
        (audit) => audit.eventType !== "KNOWLEDGE_RELEASE_IMPORTED",
      ),
    ).toBe(true);
  });
});

describe("western merge CLI negatives", () => {
  it("refuses TCM_HERB without writing an output file", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-herb-"));
    const nedl = path.join(tempDir, "nedl.json");
    const output = path.join(tempDir, "out.json");
    await writeFile(
      nedl,
      JSON.stringify({
        licenseKind: "SYNTHETIC_TEST_ONLY",
        datasetId: "nedl-2026-synthetic",
        items: [
          {
            nedlCode: "SYN-H",
            genericName: "合成示范饮片",
            drugType: "TCM_HERB",
          },
        ],
      }),
    );
    const completed = spawnSync(
      pythonBin(),
      [
        pythonScript,
        "--nedl",
        nedl,
        "--nmpa",
        path.join(ingestionRoot, "fixtures", "nmpa-public-sample.json"),
        "--yuanyanyao",
        path.join(ingestionRoot, "fixtures", "yuanyanyao-sample.json"),
        "--output",
        output,
      ],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(2);
    expect(completed.stderr).toContain("KNOWLEDGE_TCM_HERB_NOT_IN_WP21");
    await expect(readFile(output, "utf8")).rejects.toThrow();
  });

  it("refuses same-name NMPA rows without writing an output file", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-amb-"));
    const nmpa = path.join(tempDir, "nmpa.json");
    const output = path.join(tempDir, "out.json");
    await writeFile(
      nmpa,
      JSON.stringify({
        licenseKind: "SYNTHETIC_TEST_ONLY",
        items: [
          {
            approvalNumber: "国药准字H00000000",
            genericName: "合成示范西药",
          },
          {
            approvalNumber: "国药准字H11111111",
            genericName: "合成示范西药",
          },
        ],
      }),
    );
    const completed = spawnSync(
      pythonBin(),
      [
        pythonScript,
        "--nedl",
        path.join(ingestionRoot, "fixtures", "nedl-sample.json"),
        "--nmpa",
        nmpa,
        "--yuanyanyao",
        path.join(ingestionRoot, "fixtures", "yuanyanyao-sample.json"),
        "--output",
        output,
      ],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(2);
    expect(completed.stderr).toContain("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    await expect(readFile(output, "utf8")).rejects.toThrow();
  });

  it("refuses NMPA and yuanyanyao approval-number conflicts without writing output", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-cross-"));
    const nmpa = path.join(tempDir, "nmpa.json");
    const yyy = path.join(tempDir, "yyy.json");
    const output = path.join(tempDir, "out.json");
    await writeFile(
      nmpa,
      JSON.stringify({
        licenseKind: "SYNTHETIC_TEST_ONLY",
        items: [
          {
            approvalNumber: "国药准字H00000000",
            genericName: "合成示范西药",
          },
        ],
      }),
    );
    await writeFile(
      yyy,
      JSON.stringify({
        licenseKind: "SYNTHETIC_TEST_ONLY",
        items: [
          {
            approvalNumber: "国药准字H99999999",
            genericName: "合成示范西药",
            pinyin: "hechengshifanxiyao",
          },
        ],
      }),
    );
    const completed = spawnSync(
      pythonBin(),
      [
        pythonScript,
        "--nedl",
        path.join(ingestionRoot, "fixtures", "nedl-sample.json"),
        "--nmpa",
        nmpa,
        "--yuanyanyao",
        yyy,
        "--output",
        output,
      ],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(2);
    expect(completed.stderr).toContain("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    await expect(readFile(output, "utf8")).rejects.toThrow();
  });

  it("refuses NEDL same-name rows without writing output", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-nedl-"));
    const nedl = path.join(tempDir, "nedl.json");
    const output = path.join(tempDir, "out.json");
    await writeFile(
      nedl,
      JSON.stringify({
        licenseKind: "SYNTHETIC_TEST_ONLY",
        datasetId: "nedl-2026-synthetic",
        items: [
          {
            nedlCode: "SYN-001",
            genericName: "合成示范西药",
            drugType: "WESTERN",
          },
          {
            nedlCode: "SYN-001b",
            genericName: "合成示范西药",
            drugType: "WESTERN",
          },
        ],
      }),
    );
    const completed = spawnSync(
      pythonBin(),
      [
        pythonScript,
        "--nedl",
        nedl,
        "--nmpa",
        path.join(ingestionRoot, "fixtures", "nmpa-public-sample.json"),
        "--yuanyanyao",
        path.join(ingestionRoot, "fixtures", "yuanyanyao-sample.json"),
        "--output",
        output,
      ],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(2);
    expect(completed.stderr).toContain("KNOWLEDGE_AMBIGUOUS_IDENTITY");
    await expect(readFile(output, "utf8")).rejects.toThrow();
  });
});
