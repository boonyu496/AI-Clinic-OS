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
  westernKnowledgeOfficialTestSourceUrl,
  westernKnowledgeOfficialUnverifiedSourceUrl,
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
const AUDIT_ID_2 = "33333333-3333-4333-8333-333333333333";
const AUDIT_ID_3 = "44444444-4444-4444-8444-444444444444";
const AUDIT_ID_4 = "55555555-5555-4555-8555-555555555555";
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
  extras: { auditId?: string; releaseId?: string } = {},
) {
  return {
    tenantId: "ten_a",
    clinicId: "cli_a",
    actorId: "importer@host",
    actorRole: westernKnowledgeFixtureImporterRole,
    correlationId: "corr-wp21-official",
    releaseId: extras.releaseId ?? RELEASE_ID,
    auditId: extras.auditId ?? AUDIT_ID,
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
    expect(result.release.sourceUrl).toBe(
      westernKnowledgeOfficialTestSourceUrl,
    );
    expect(result.release.versionLabel).toBe("wp21-official-test-extract");
    expect(result.release.sourceRevision).toMatch(
      /^extract-sha256:[a-f0-9]{64}$/,
    );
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
        { auditId: AUDIT_ID_2 },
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
        { auditId: AUDIT_ID_3 },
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
        { auditId: AUDIT_ID_4 },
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

  it("rejects forged generatedBy plus unmapped NMPA fields without a release", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("NEDL-UNMAPPED-999"),
            genericName: "未登记药",
            drugType: "WESTERN",
            nedlCode: "NEDL-UNMAPPED-999",
            dataSource: "NEDL_NMPA_PUBLIC",
            approvalNumber: "国药准字H99999999",
            manufacturer: "伪造厂家",
          },
        ]),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
  });

  it("rejects an unmapped approval, a mismatched product link, and pure NEDL NMPA fields", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const unmapped = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
            approvalNumber: "国药准字H00000001",
          },
        ]),
      ),
    );
    expect(unmapped).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });

    const mismatch = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_W,
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_NMPA_PUBLIC",
            approvalNumber: "国药准字H12345678",
          },
        ]),
        { auditId: AUDIT_ID_2 },
      ),
    );
    expect(mismatch).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });

    const pureNedl = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
            manufacturer: "未核验厂家",
          },
        ]),
        { auditId: AUDIT_ID_3 },
      ),
    );
    expect(pureNedl).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
  });

  it("treats a lost commit receipt after a successful write as imported, not failed", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextStagedCommitAck = true;
    const result = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_IMPORTED");
    expect(repository.releases).toHaveLength(1);
    expect(repository.releases[0]).toMatchObject({
      status: "STAGED",
      reviewStatus: "DRAFT",
      sourceUrl: westernKnowledgeOfficialUnverifiedSourceUrl,
      versionLabel: "unverified-extract",
    });
    expect(repository.audits.map((audit) => audit.eventType)).toEqual([
      "KNOWLEDGE_RELEASE_IMPORTED",
    ]);
  });

  it("keeps outcome unknown when the write never landed and does not record IMPORT_FAILED", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextUnpersistedCommitAck = true;
    const result = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN",
    });
    expect(result.message).toMatch(/不要换新键盲重试/);
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
    expect(repository.audits).toEqual([]);
  });

  it("stays unknown when confirmation reads time out after a lost receipt", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextStagedCommitAck = true;
    repository.failNextConfirmRead = true;
    const result = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN",
    });
    expect(repository.releases).toHaveLength(1);
    expect(
      repository.audits.every(
        (audit) => audit.eventType !== "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      ),
    ).toBe(true);
  });

  it("does not classify a failed failure-audit write as a determined import failure", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextDrugId = persistRowId("NEDL-P-001");
    repository.failNextPersistAudit = true;
    const result = await importWesternOfficialIdentity(
      officialRequest(
        repository,
        officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ]),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN",
    });
    expect(repository.releases).toEqual([]);
    expect(repository.drugs).toEqual([]);
    expect(repository.audits).toEqual([]);
  });

  it("refuses a payload that claims the extract is officially verified", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await importWesternOfficialIdentity(
      officialRequest(repository, {
        ...officialPayload([
          {
            sourceIdentityId: NEDL_P,
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ]),
        provenanceStatus: "OFFICIAL_VERIFIED",
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
    expect(repository.releases).toEqual([]);
  });
});
