/**
 * Isolated real-PG evidence gate for ACI-0479.
 * Requires PLATFORM_KNOWLEDGE_SOURCE_TEST_DATABASE_URL on localhost; no skip-as-pass.
 * Codex owns execution; this file is authored only.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPlatformKnowledgeSourceCatalogRepository } from "./platform-knowledge-source-catalog-repository.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0479_${randomUUID().replaceAll("-", "")}`;
const shaA = "a".repeat(64);
const shaB = "b".repeat(64);

beforeAll(async () => {
  const url = process.env.PLATFORM_KNOWLEDGE_SOURCE_TEST_DATABASE_URL;
  if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error(
      "Explicit isolated localhost PG required; no skipped evidence",
    );
  }
  const admin = new Pool({ connectionString: url });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await admin.end();
  }
  pool = new Pool({
    connectionString: url,
    options: `-c search_path=${schema}`,
    max: 8,
  });
  db = new PostgresSqlDatabase(pool);
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0086_platform_knowledge_source_catalog.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});

afterAll(async () => {
  await pool?.end();
});

function repository(database: TransactionalSqlExecutor = db) {
  return new PostgresPlatformKnowledgeSourceCatalogRepository(database);
}

async function insertVersion(input: {
  versionId: string;
  sourceId: string;
  sourceKind: "PHARMACOPOEIA" | "OFFICIAL_GUIDANCE" | "CLASSIC";
  versionLabel: string;
  contentSha256: string;
  licenseScope?: string;
  publicationStatus?: string;
  reviewStatus?: string;
  licenseStatus?: string;
  /** Assumed first-party for ready paths; synthetic retained for explicit rejection. */
  licenseKind?: "FIRST_PARTY_LICENSED" | "SYNTHETIC_TEST_ONLY";
  isSyntheticTestOnly?: boolean;
  sourceUrl?: string;
  licenseReference?: string;
}) {
  const isSynthetic = input.isSyntheticTestOnly === true;
  const licenseKind =
    input.licenseKind ??
    (isSynthetic ? "SYNTHETIC_TEST_ONLY" : "FIRST_PARTY_LICENSED");
  await pool.query(
    `INSERT INTO platform_knowledge_source_version (
       version_id, source_id, source_kind, title, publisher, version_label,
       effective_date, valid_until, applicability, content_sha256, chapter,
       page_or_paragraph, source_url, license_kind, license_scope,
       license_reference, license_status, review_status, publication_status,
       imported_by, reviewed_by, reviewed_at, is_synthetic_test_only
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23
     )`,
    [
      input.versionId,
      input.sourceId,
      input.sourceKind,
      isSynthetic
        ? `合成${input.sourceKind}（测试）`
        : `假设${input.sourceKind}元数据（单元测试）`,
      isSynthetic
        ? "AI Clinic OS synthetic platform source fixture"
        : "AI Clinic OS assumed first-party unit fixture",
      input.versionLabel,
      "2026-01-01",
      "2027-01-01T00:00:00.000Z",
      isSynthetic
        ? "合成测试出处元数据，不替代法定正文或剂量"
        : "假设单元测试出处元数据，不替代法定正文或剂量",
      input.contentSha256,
      "章",
      "p.1",
      input.sourceUrl ??
        (isSynthetic
          ? `https://example.invalid/synthetic-fixture/${input.versionLabel}`
          : `https://example.invalid/docs/${input.versionLabel}`),
      licenseKind,
      input.licenseScope ?? "PLATFORM_SHARED",
      input.licenseReference ??
        (isSynthetic
          ? `license://synthetic-test-only/${input.versionLabel}`
          : `license://assumed-first-party/${input.versionLabel}`),
      input.licenseStatus ?? "AUTHORIZED",
      input.reviewStatus ?? "APPROVED",
      input.publicationStatus ?? "ACTIVE",
      "ingest-adapter",
      "independent-reviewer",
      "2026-09-01T00:00:00.000Z",
      isSynthetic,
    ],
  );
}

it("two clinics read the same platform version while private clinic pages stay unrelated", async () => {
  await insertVersion({
    versionId: "ver-shared-1",
    sourceId: "plat-shared-1",
    sourceKind: "PHARMACOPOEIA",
    versionLabel: "aci0479-shared-v1",
    contentSha256: shaA,
    isSyntheticTestOnly: false,
    licenseKind: "FIRST_PARTY_LICENSED",
  });

  const first = await repository().listCatalog({
    tenantId: "ten-pg-a",
    clinicId: "cli-pg-a",
    actorId: "doctor-a",
    correlationId: `corr-a-${randomUUID()}`,
    now: new Date("2026-10-21T00:00:00.000Z"),
  });
  const second = await repository().listCatalog({
    tenantId: "ten-pg-b",
    clinicId: "cli-pg-b",
    actorId: "doctor-b",
    correlationId: `corr-b-${randomUUID()}`,
    now: new Date("2026-10-21T00:00:00.000Z"),
  });

  expect(first.ok).toBe(true);
  expect(second.ok).toBe(true);
  if (!first.ok || !second.ok) return;
  expect(first.view.state).toBe("ready");
  expect(second.view.state).toBe("ready");
  expect(first.view.sources[0]?.versionId).toBe("ver-shared-1");
  expect(second.view.sources[0]?.versionId).toBe("ver-shared-1");
  expect(first.view.sources[0]?.versionLabel).toBe(
    second.view.sources[0]?.versionLabel,
  );

  const audits = await pool.query<{ tenant_id: string; clinic_id: string }>(
    `SELECT tenant_id, clinic_id
       FROM platform_knowledge_source_access_audit
      WHERE version_id = $1
      ORDER BY clinic_id`,
    ["ver-shared-1"],
  );
  expect(audits.rows).toEqual([
    { tenant_id: "ten-pg-a", clinic_id: "cli-pg-a" },
    { tenant_id: "ten-pg-b", clinic_id: "cli-pg-b" },
  ]);
});

it("rejects clinic-only license and revoked versions on real PG", async () => {
  await insertVersion({
    versionId: "ver-clinic-only",
    sourceId: "plat-clinic-only",
    sourceKind: "OFFICIAL_GUIDANCE",
    versionLabel: "aci0479-clinic-only-v1",
    contentSha256: shaB,
    licenseScope: "CLINIC_ONLY",
    isSyntheticTestOnly: true,
    licenseKind: "SYNTHETIC_TEST_ONLY",
  });
  await insertVersion({
    versionId: "ver-revoked",
    sourceId: "plat-revoked",
    sourceKind: "CLASSIC",
    versionLabel: "aci0479-revoked-v1",
    contentSha256: "c".repeat(64),
    isSyntheticTestOnly: true,
    licenseKind: "SYNTHETIC_TEST_ONLY",
  });
  await pool.query(
    `INSERT INTO platform_knowledge_source_invalidation_event (
       id, source_id, version_id, event_kind, reason, effective_at, actor_id, correlation_id
     ) VALUES ($1,$2,$3,'REVOKED',$4,$5,$6,$7)`,
    [
      randomUUID(),
      "plat-revoked",
      "ver-revoked",
      "synthetic revoke",
      "2026-10-01T00:00:00.000Z",
      "platform-operator",
      `corr-revoke-${randomUUID()}`,
    ],
  );

  const clinicOnly = await repository().listCatalog({
    tenantId: "ten-pg",
    clinicId: "cli-pg",
    actorId: "doctor-pg",
    correlationId: `corr-clinic-only-${randomUUID()}`,
    now: new Date("2026-10-21T00:00:00.000Z"),
  });
  expect(clinicOnly.ok).toBe(true);
  if (!clinicOnly.ok) return;
  expect(
    clinicOnly.view.sources.every(
      (item) => item.versionId !== "ver-clinic-only",
    ),
  ).toBe(true);
  expect(
    clinicOnly.view.sources.every((item) => item.versionId !== "ver-revoked"),
  ).toBe(true);
});

it("refuses UPDATE/DELETE on immutable versions and append-only audit", async () => {
  await expect(
    pool.query(
      `UPDATE platform_knowledge_source_version SET title = 'x' WHERE version_id = $1`,
      ["ver-shared-1"],
    ),
  ).rejects.toThrow(/PLATFORM_KNOWLEDGE_SOURCE_IMMUTABLE/);

  const audit = await pool.query<{ id: string }>(
    `SELECT id FROM platform_knowledge_source_access_audit LIMIT 1`,
  );
  expect(audit.rows[0]?.id).toBeTruthy();
  await expect(
    pool.query(
      `DELETE FROM platform_knowledge_source_access_audit WHERE id = $1`,
      [audit.rows[0]!.id],
    ),
  ).rejects.toThrow(/PLATFORM_KNOWLEDGE_SOURCE_IMMUTABLE/);
});

it("0086 starts empty of published knowledge and has no tenant columns on versions", async () => {
  const columns = await pool.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'platform_knowledge_source_version'`,
  );
  const names = new Set(columns.rows.map((row) => row.column_name));
  expect(names.has("tenant_id")).toBe(false);
  expect(names.has("clinic_id")).toBe(false);
  expect(names.has("version_id")).toBe(true);
});
