import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  importWesternKnowledgeFixtures,
  importWesternKnowledgeMergedFile,
  importWesternOfficialIdentity,
  type MergedWesternKnowledgePayload,
} from "./knowledge-western-import-entry.js";
import {
  stableWesternKnowledgeDrugId,
  westernKnowledgeDrugRowId,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeGeneratedBy,
  westernKnowledgeOfficialGeneratedBy,
} from "./knowledge-western-ingestion.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const ingestionRoot = path.join(repoRoot, "tools", "knowledge-ingestion");
const officialScript = path.join(
  ingestionRoot,
  "scripts",
  "parse_nedl_identity.py",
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
const AUDIT_ID = "22222222-2222-4222-8222-222222222222";
const NEDL_W = stableWesternKnowledgeDrugId("NEDL-W-001");
const NEDL_P = stableWesternKnowledgeDrugId("NEDL-P-001");

function persistRowId(nedlCode: string): string {
  return westernKnowledgeDrugRowId({
    tenantId: "ten_a",
    clinicId: "cli_a",
    releaseId: RELEASE_ID,
    nedlCode,
  });
}

function officialPayload(
  items: Array<Record<string, unknown>>,
): MergedWesternKnowledgePayload {
  return {
    datasetId: "nedl-2026-identity",
    sourceKind: "OFFICIAL",
    licenseKind: "OFFICIAL_PUBLIC_NOTICE",
    reviewStatus: "DRAFT",
    releaseStatus: "STAGED",
    persistStatus: "NOT_PERSISTED",
    generatedBy: westernKnowledgeOfficialGeneratedBy,
    isPatientRecord: false,
    items,
  };
}

function officialRequest(
  repository: InMemoryKnowledgeReferenceCatalogRepository,
  payload: MergedWesternKnowledgePayload,
) {
  return {
    tenantId: "ten_a",
    clinicId: "cli_a",
    actorId: "importer@host",
    actorRole: westernKnowledgeFixtureImporterRole,
    correlationId: "corr-wp21-official",
    releaseId: RELEASE_ID,
    auditId: AUDIT_ID,
    importedAt: "2026-09-18T00:00:00.000Z",
    payload,
    repository,
  };
}

describe("importWesternOfficialIdentity", () => {
  it("persists Python official identity extracts as DRAFT/STAGED", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-official-"));
    const output = path.join(tempDir, "official.json");
    const completed = spawnSync(
      pythonBin(),
      [
        officialScript,
        "--nmpa",
        path.join(
          ingestionRoot,
          "fixtures",
          "nmpa-official-public-sample.json",
        ),
        "--output",
        output,
      ],
      { encoding: "utf8" },
    );
    expect(completed.status).toBe(0);
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternKnowledgeMergedFile({
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: westernKnowledgeFixtureImporterRole,
      correlationId: "corr-wp21-official",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      importedAt: "2026-09-18T00:00:00.000Z",
      payloadPath: output,
      readFile: (payloadPath) =>
        import("node:fs/promises").then((fs) =>
          fs.readFile(payloadPath, "utf8"),
        ),
      repository,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.reviewStatus).toBe("DRAFT");
    expect(result.release.status).toBe("STAGED");
    expect(result.release.sourceKind).toBe("OFFICIAL");
    expect(result.release.licenseKind).toBe("OFFICIAL_PUBLIC_NOTICE");
    expect(result.release.datasetId).toBe("nedl-2026-identity");
    expect(result.release.isPatientRecord).toBe(false);
    expect(result.drugs.map((row) => row.nedlCode).sort()).toEqual([
      "NEDL-P-001",
      "NEDL-W-001",
    ]);
    expect(
      result.drugs.find((row) => row.nedlCode === "NEDL-W-001")?.dataSource,
    ).toBe("NEDL_NMPA_PUBLIC");
    expect(
      result.drugs.find((row) => row.nedlCode === "NEDL-P-001")?.dataSource,
    ).toBe("NEDL_2026");
    expect(result.drugs.every((row) => row.reviewStatus === "DRAFT")).toBe(
      true,
    );
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_IMPORTED");
    expect(JSON.stringify(result.audit)).not.toMatch(/说明书|indications/);
    expect(result.drugs[0]?.id).toBe(persistRowId(result.drugs[0]!.nedlCode!));
  });

  it("keeps the synthetic persist entry closed to official payloads", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternKnowledgeFixtures(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
  });

  it("refuses SYN- mix, label prose, herbs, and duplicate NEDL codes", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const synMix = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("SYN-001"),
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "SYN-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(synMix).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });

    const prose = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
            indications: "用于感染的说明书正文",
          },
        ]),
      ),
    );
    expect(prose).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
    });

    const herb = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("NEDL-H-001"),
            genericName: "甘草",
            drugType: "TCM_HERB",
            nedlCode: "NEDL-H-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(herb).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
    });

    const duplicate = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
          },
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林胶囊",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(duplicate).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
    });
    expect(repository.drugs).toEqual([]);
    expect(repository.releases).toEqual([]);
    expect(
      repository.audits.every(
        (audit) => audit.eventType === "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      ),
    ).toBe(true);
    expect(JSON.stringify(repository.audits)).not.toMatch(/说明书正文/);
  });

  it("refuses a synthetic generatedBy on the official entry", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternOfficialIdentity(
      officialRequest(repository, {
        datasetId: "nedl-2026-identity",
        sourceKind: "OFFICIAL",
        licenseKind: "OFFICIAL_PUBLIC_NOTICE",
        persistStatus: "NOT_PERSISTED",
        generatedBy: westernKnowledgeGeneratedBy,
        items: [
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ],
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.drugs).toEqual([]);
  });
});
