import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import { stableWesternKnowledgeDrugId } from "../domain/knowledge-western-ingestion.js";
import {
  parseStageWesternKnowledgeArgs,
  stageWesternKnowledgeFromCli,
} from "./stage-western-knowledge.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const AUDIT_ID = "22222222-2222-4222-8222-222222222222";

const trustedEnv = {
  KNOWLEDGE_WP21_TENANT_ID: "ten_a",
  KNOWLEDGE_WP21_CLINIC_ID: "cli_a",
  KNOWLEDGE_WP21_ACTOR_ID: "importer@host",
};

describe("parseStageWesternKnowledgeArgs", () => {
  it("refuses live flags, CLI roles, and non-UUID ids", () => {
    expect(() =>
      parseStageWesternKnowledgeArgs(["--live-nmpa", "--payload", "x.json"]),
    ).toThrow(/KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED/);
    expect(() =>
      parseStageWesternKnowledgeArgs(["--actor-role", "PLATFORM_ADMIN"]),
    ).toThrow(/KNOWLEDGE_ACTOR_NOT_AUTHORIZED/);
    expect(() =>
      parseStageWesternKnowledgeArgs([
        "--payload",
        "western.json",
        "--correlation-id",
        "corr-wp21",
        "--release-id",
        "rel-1",
        "--audit-id",
        AUDIT_ID,
      ]),
    ).toThrow(/UUID/);
  });

  it("accepts UUID persist metadata without treating CLI as authorization", () => {
    expect(
      parseStageWesternKnowledgeArgs([
        "--payload",
        "western.json",
        "--correlation-id",
        "corr-wp21",
        "--release-id",
        RELEASE_ID,
        "--audit-id",
        AUDIT_ID,
      ]),
    ).toMatchObject({
      payload: "western.json",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
    });
  });
});

describe("stageWesternKnowledgeFromCli", () => {
  it("fails closed without trusted env identity and does not persist", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await stageWesternKnowledgeFromCli(
      {
        payload: "missing.json",
        correlationId: "corr-wp21",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-17T00:00:00.000Z",
      },
      {},
      { repository },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("KNOWLEDGE_ACTOR_NOT_AUTHORIZED");
    expect(repository.drugs).toEqual([]);
  });

  it("rejects a non-synthetic payload from the file entry with a failure audit", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-cli-"));
    const payload = path.join(tempDir, "live.json");
    await writeFile(
      payload,
      JSON.stringify({
        datasetId: "unverified-live",
        sourceKind: "NMPA_PUBLIC_QUERY",
        licenseKind: "NMPA_PUBLIC_QUERY",
        persistStatus: "NOT_PERSISTED",
        items: [
          {
            id: "14a21d91-485b-531e-9988-5c37a0faa41b",
            genericName: "合成示范西药",
            drugType: "WESTERN",
            dataSource: "NEDL_SYNTHETIC",
          },
        ],
      }),
    );
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await stageWesternKnowledgeFromCli(
      {
        payload,
        correlationId: "corr-wp21",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-17T00:00:00.000Z",
      },
      trustedEnv,
      { repository },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED");
    expect(repository.drugs).toEqual([]);
    expect(repository.releases).toEqual([]);
    expect(repository.audits[0]).toMatchObject({
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
    });
  });

  it("rejects allowlist-spoofed env identities without persisting", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await stageWesternKnowledgeFromCli(
      {
        payload: "missing.json",
        correlationId: "corr-wp21",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-17T00:00:00.000Z",
      },
      {
        KNOWLEDGE_WP21_TENANT_ID: "ten_a",
        KNOWLEDGE_WP21_CLINIC_ID: "cli_a",
        KNOWLEDGE_WP21_ACTOR_ID: "someone-else",
      },
      { repository },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("KNOWLEDGE_ACTOR_NOT_AUTHORIZED");
    expect(repository.drugs).toEqual([]);
    expect(repository.audits).toEqual([]);
  });

  it("routes official generatedBy payloads to the official env allowlist", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-official-cli-"));
    const payload = path.join(tempDir, "official.json");
    await writeFile(
      payload,
      JSON.stringify({
        datasetId: "nedl-2026-identity",
        sourceKind: "OFFICIAL",
        licenseKind: "OFFICIAL_PUBLIC_NOTICE",
        reviewStatus: "DRAFT",
        releaseStatus: "STAGED",
        persistStatus: "NOT_PERSISTED",
        generatedBy: "tools/knowledge-ingestion/scripts/parse_nedl_identity.py",
        isPatientRecord: false,
        items: [
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("NEDL-W-001"),
            genericName: "阿莫西林",
            drugType: "WESTERN",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
          },
        ],
      }),
    );
    const syntheticOnly = await stageWesternKnowledgeFromCli(
      {
        payload,
        correlationId: "corr-wp21-official",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-18T00:00:00.000Z",
      },
      trustedEnv,
      { repository: new InMemoryKnowledgeReferenceCatalogRepository() },
    );
    expect(syntheticOnly.ok).toBe(false);
    expect(syntheticOnly.message).toContain("KNOWLEDGE_ACTOR_NOT_AUTHORIZED");

    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = await stageWesternKnowledgeFromCli(
      {
        payload,
        correlationId: "corr-wp21-official",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-18T00:00:00.000Z",
      },
      {
        KNOWLEDGE_WP21_OFFICIAL_TENANT_ID: "ten_a",
        KNOWLEDGE_WP21_OFFICIAL_CLINIC_ID: "cli_a",
        KNOWLEDGE_WP21_OFFICIAL_ACTOR_ID: "importer@host",
      },
      { repository },
    );
    expect(result.ok).toBe(true);
    expect(result.message).toContain("reviewStatus=DRAFT");
    expect(result.message).toContain("status=STAGED");
    expect(repository.drugs).toHaveLength(1);
    expect(repository.drugs[0]).toMatchObject({
      nedlCode: "NEDL-W-001",
      dataSource: "NEDL_2026",
      reviewStatus: "DRAFT",
    });
    expect(repository.releases[0]).toMatchObject({
      sourceKind: "OFFICIAL",
      licenseKind: "OFFICIAL_PUBLIC_NOTICE",
      status: "STAGED",
      reviewStatus: "DRAFT",
      sourceUrl: "unverified://operator-extract",
      versionLabel: "unverified-extract",
    });
  });

  it("does not tell the operator to retry with new keys when the write outcome is unknown", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "wp21-unknown-cli-"));
    const payload = path.join(tempDir, "official.json");
    await writeFile(
      payload,
      JSON.stringify({
        datasetId: "nedl-2026-identity",
        sourceKind: "OFFICIAL",
        licenseKind: "OFFICIAL_PUBLIC_NOTICE",
        reviewStatus: "DRAFT",
        releaseStatus: "STAGED",
        persistStatus: "NOT_PERSISTED",
        generatedBy: "tools/knowledge-ingestion/scripts/parse_nedl_identity.py",
        isPatientRecord: false,
        items: [
          {
            sourceIdentityId: stableWesternKnowledgeDrugId("NEDL-P-001"),
            genericName: "复方丹参片",
            drugType: "TCM_PATENT",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_2026",
          },
        ],
      }),
    );
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    repository.failNextUnpersistedCommitAck = true;
    const result = await stageWesternKnowledgeFromCli(
      {
        payload,
        correlationId: "corr-wp21-official",
        releaseId: RELEASE_ID,
        auditId: AUDIT_ID,
        importedAt: "2026-09-18T00:00:00.000Z",
      },
      {
        KNOWLEDGE_WP21_OFFICIAL_TENANT_ID: "ten_a",
        KNOWLEDGE_WP21_OFFICIAL_CLINIC_ID: "cli_a",
        KNOWLEDGE_WP21_OFFICIAL_ACTOR_ID: "importer@host",
      },
      { repository },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("KNOWLEDGE_WRITE_OUTCOME_UNKNOWN");
    expect(result.message).toContain("不要换新键盲重试");
    expect(result.message).toContain(RELEASE_ID);
    expect(result.message).toContain(AUDIT_ID);
    expect(result.message).not.toContain("IMPORT_FAILED");
    expect(repository.releases).toEqual([]);
    expect(repository.audits).toEqual([]);
  });
});
