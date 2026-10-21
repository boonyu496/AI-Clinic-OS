import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPlatformKnowledgeSourceCatalogRepository } from "./platform-knowledge-source-catalog-repository.js";

const sha = "a".repeat(64);

/** Assumed FIRST_PARTY unit fixture — not a real license or publication claim. */
function readyRow(overrides: Record<string, unknown> = {}) {
  return {
    version_id: "ver-pharmacopoeia-1",
    source_id: "plat-pharmacopoeia-1",
    source_kind: "PHARMACOPOEIA",
    title: "假设药典元数据（单元测试）",
    publisher: "AI Clinic OS assumed first-party unit fixture",
    version_label: "aci0479-assumed-v1",
    effective_date: "2026-01-01",
    valid_until: "2027-01-01T00:00:00.000Z",
    applicability: "假设单元测试出处元数据，不替代法定药典或剂量",
    content_sha256: sha,
    chapter: "通则",
    page_or_paragraph: "p.1",
    source_url: "https://example.invalid/docs/pharmacopoeia-v1",
    license_kind: "FIRST_PARTY_LICENSED",
    license_scope: "PLATFORM_SHARED",
    license_reference: "license://assumed-first-party/aci0479-pharmacopoeia",
    license_status: "AUTHORIZED",
    review_status: "APPROVED",
    publication_status: "ACTIVE",
    imported_by: "ingest-adapter",
    reviewed_by: "independent-reviewer",
    reviewed_at: "2026-09-01T00:00:00.000Z",
    is_synthetic_test_only: false,
    ...overrides,
  };
}

function fakeDb(
  handler: (sql: string, values: readonly unknown[]) => { rows: unknown[] },
): TransactionalSqlExecutor {
  const executor: SqlExecutor = {
    query: async <Row>(text: string, values: readonly unknown[]) =>
      handler(text, values) as { rows: Row[] },
  };
  return {
    query: executor.query,
    transaction: async (work) => work(executor),
  };
}

describe("PostgresPlatformKnowledgeSourceCatalogRepository", () => {
  it("lists ready platform metadata and writes per-version access audit in one transaction", async () => {
    const statements: string[] = [];
    const valuesLog: unknown[][] = [];
    const repository = new PostgresPlatformKnowledgeSourceCatalogRepository(
      fakeDb((sql, values) => {
        statements.push(sql);
        valuesLog.push([...values]);
        if (sql.includes("FROM platform_knowledge_source_version")) {
          return { rows: [readyRow()] };
        }
        if (sql.includes("FROM platform_knowledge_source_invalidation_event")) {
          return { rows: [] };
        }
        return { rows: [] };
      }),
    );

    const result = await repository.listCatalog({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      correlationId: "corr-platform-1",
      now: new Date("2026-10-21T00:00:00.000Z"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.state).toBe("ready");
    expect(result.view.sources[0]).toMatchObject({
      sourceId: "plat-pharmacopoeia-1",
      versionId: "ver-pharmacopoeia-1",
      sourceKind: "PHARMACOPOEIA",
      ownershipScope: "PLATFORM",
    });
    expect(result.view.sources[0]).not.toHaveProperty("licenseReference");
    expect(
      statements.some((item) =>
        item.includes("platform_knowledge_source_access_audit"),
      ),
    ).toBe(true);
    expect(
      valuesLog.some(
        (row) =>
          row.includes("tenant-a") &&
          row.includes("clinic-a") &&
          row.includes("doctor-1") &&
          row.includes("ver-pharmacopoeia-1") &&
          row.includes("corr-platform-1"),
      ),
    ).toBe(true);
  });

  it("keeps clinic scopes out of platform version SELECT and still audits empty catalog", async () => {
    const statements: string[] = [];
    const repository = new PostgresPlatformKnowledgeSourceCatalogRepository(
      fakeDb((sql) => {
        statements.push(sql);
        return { rows: [] };
      }),
    );
    const result = await repository.listCatalog({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      correlationId: "corr-empty",
      now: new Date("2026-10-21T00:00:00.000Z"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.state).toBe("not-configured");
    const versionSelect = statements.find((item) =>
      item.includes("FROM platform_knowledge_source_version"),
    );
    expect(versionSelect).toBeDefined();
    expect(versionSelect).not.toMatch(/tenant_id|clinic_id/);
    expect(
      statements.some((item) =>
        item.includes("INSERT INTO platform_knowledge_source_access_audit"),
      ),
    ).toBe(true);
  });

  it("marks revoked versions ineligible and returns stale without ready sources", async () => {
    const repository = new PostgresPlatformKnowledgeSourceCatalogRepository(
      fakeDb((sql) => {
        if (sql.includes("FROM platform_knowledge_source_version")) {
          return { rows: [readyRow()] };
        }
        if (sql.includes("FROM platform_knowledge_source_invalidation_event")) {
          return {
            rows: [
              {
                version_id: "ver-pharmacopoeia-1",
                event_kind: "REVOKED",
                effective_at: "2026-10-01T00:00:00.000Z",
              },
            ],
          };
        }
        return { rows: [] };
      }),
    );
    const result = await repository.listCatalog({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      correlationId: "corr-revoked",
      now: new Date("2026-10-21T00:00:00.000Z"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.state).toBe("stale");
    expect(result.view.sources).toEqual([]);
  });

  it("returns unavailable when required access audit cannot commit", async () => {
    const database: TransactionalSqlExecutor = {
      query: vi.fn(),
      transaction: async () => {
        throw new SqlTransactionCommitUnknownError(new Error("ack lost"));
      },
    };
    const repository = new PostgresPlatformKnowledgeSourceCatalogRepository(
      database,
    );
    const result = await repository.listCatalog({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      correlationId: "corr-audit-fail",
    });
    expect(result.ok).toBe(false);
    expect(result.view.state).toBe("unavailable");
    expect(result.view.sources).toEqual([]);
  });

  it("returns unavailable when platform schema is missing", async () => {
    const repository = new PostgresPlatformKnowledgeSourceCatalogRepository(
      fakeDb(() => {
        const error = Object.assign(
          new Error(
            'relation "platform_knowledge_source_version" does not exist',
          ),
          {
            code: "42P01",
          },
        );
        throw error;
      }),
    );
    const result = await repository.listCatalog({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      actorId: "doctor-1",
      correlationId: "corr-missing-schema",
    });
    expect(result.ok).toBe(false);
    expect(result.view.state).toBe("unavailable");
  });

  it("0086 is additive empty catalog SQL without clinical tenant or private migration", () => {
    const sql = readFileSync(
      new URL(
        "../../migrations/0086_platform_knowledge_source_catalog.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toMatch(/platform_knowledge_source_version/);
    expect(sql).toMatch(/platform_knowledge_source_invalidation_event/);
    expect(sql).toMatch(/platform_knowledge_source_access_audit/);
    expect(sql).toMatch(/PHARMACOPOEIA/);
    expect(sql).toMatch(/OFFICIAL_GUIDANCE/);
    expect(sql).toMatch(/CLASSIC/);
    expect(sql).not.toMatch(/INSERT INTO platform_knowledge_source_version/i);
    expect(sql).not.toMatch(/knowledge_source_catalog/);
    expect(sql).not.toMatch(
      /tenant_id text NOT NULL,\s*clinic_id text NOT NULL,\s*source_kind/i,
    );
  });
});
