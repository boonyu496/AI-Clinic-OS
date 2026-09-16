import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { KnowledgeImportPersistError } from "./knowledge-western-ingestion.js";
import {
  importWesternKnowledgeFixtures,
  importWesternKnowledgeMergedFile,
  type MergedWesternKnowledgePayload,
} from "./knowledge-western-import-entry.js";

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

function mergedPayload(
  items: Array<Record<string, unknown>>,
): MergedWesternKnowledgePayload {
  return {
    datasetId: "nedl-2026-synthetic",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    reviewStatus: "DRAFT",
    releaseStatus: "STAGED",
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
    actorRole: "PLATFORM_ADMIN",
    correlationId: "corr-wp21",
    releaseId: overrides.releaseId ?? "rel-1",
    auditId: overrides.auditId ?? "aud-1",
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
      actorRole: "PLATFORM_ADMIN",
      correlationId: "corr-wp21",
      releaseId: "rel-1",
      auditId: "aud-1",
      importedAt: "2026-09-17T00:00:00.000Z",
      payloadPath: output,
      readFile,
      repository,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewStatus).toBe("DRAFT");
    const persisted = await repository.listDrugs({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: "rel-1",
    });
    expect(persisted).toHaveLength(2);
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
          {
            id: "drug:nedl:SYN-001",
            genericName: "合成示范西药",
            drugType: "WESTERN",
            approvalNumber: "国药准字H00000000",
            dataSource: "NEDL_NMPA_MERGED_FIXTURE",
          },
          {
            id: "drug:nedl:SYN-001b",
            genericName: "合成示范西药",
            drugType: "WESTERN",
            approvalNumber: "国药准字H11111111",
            dataSource: "NEDL_NMPA_MERGED_FIXTURE",
          },
        ]),
        { auditId: "aud-2" },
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
        releaseId: "rel-1",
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
    repository.failNextDrugId = "drug:nedl:SYN-002";
    const payload = JSON.parse(
      await readFile(
        path.join(ingestionRoot, "fixtures", "nedl-sample.json"),
        "utf8",
      ),
    ) as { items: Array<Record<string, unknown>> };
    const result = importWesternKnowledgeFixtures(
      importRequest(
        repository,
        mergedPayload(
          payload.items.map((item) => ({
            ...item,
            id: `drug:nedl:${item.nedlCode}`,
            dataSource: "NEDL_SYNTHETIC",
          })),
        ),
      ),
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
      importRequest(
        repository,
        mergedPayload([
          {
            id: "drug:nedl:SYN-001",
            genericName: "合成示范西药",
            drugType: "WESTERN",
            nedlCode: "SYN-001",
            dataSource: "NEDL_SYNTHETIC",
          },
        ]),
      ),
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
    const payload = mergedPayload([
      {
        id: "drug:nedl:SYN-001",
        genericName: "合成示范西药",
        drugType: "WESTERN",
        nedlCode: "SYN-001",
        dataSource: "NEDL_SYNTHETIC",
      },
    ]);
    const first = await importWesternKnowledgeFixtures(
      importRequest(repository, payload),
    );
    expect(first.ok).toBe(true);
    const second = await importWesternKnowledgeFixtures(
      importRequest(repository, payload, {
        releaseId: "rel-2",
        auditId: "aud-2",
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
});
