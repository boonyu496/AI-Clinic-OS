/**
 * Isolated real-PG evidence for ACI-0482 clinic platform source adoption.
 * Requires CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL on localhost; no skip-as-pass.
 * Synthetic fixture only — never labels fixture as real source rights.
 * Codex owns execution; this file is authored only.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicPlatformSourceAdoptionStore } from "./clinic-platform-source-adoption-store.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0482_${randomUUID().replaceAll("-", "")}`;
const SHA = "a".repeat(64);
const PRODUCT_BODY = "ACI0484_PG_SYNTHETIC_PRODUCT_BODY_NOT_REAL_SOURCE";
const PRODUCT_SHA = createHash("sha256")
  .update(PRODUCT_BODY, "utf8")
  .digest("hex");
const NOW = new Date("2026-10-21T12:00:00.000Z");

beforeAll(async () => {
  const url = process.env.CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL;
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
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0087_clinic_platform_source_adoption.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0081_platform_drug_reference.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0082_platform_drug_reference_audit.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0083_platform_drug_instruction_versions.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0084_platform_drug_instruction_eligibility.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0085_platform_drug_instruction_license_scope.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0088_clinic_platform_product_instruction_adoption.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});

afterAll(async () => {
  await pool?.end();
});

function store(database: TransactionalSqlExecutor = db) {
  return new PostgresClinicPlatformSourceAdoptionStore(database);
}

async function insertVersion(input: {
  versionId: string;
  sourceId: string;
  sourceKind: "PHARMACOPOEIA" | "OFFICIAL_GUIDANCE" | "CLASSIC";
  versionLabel: string;
  contentSha256: string;
  isSyntheticTestOnly?: boolean;
  validUntil?: string;
  licenseStatus?: string;
}) {
  const isSynthetic = input.isSyntheticTestOnly === true;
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
      input.validUntil ?? "2027-01-01T00:00:00.000Z",
      isSynthetic
        ? "合成测试出处元数据，不替代法定正文或剂量"
        : "假设单元测试出处元数据，不替代法定正文或剂量",
      input.contentSha256,
      "章",
      "p.1",
      isSynthetic
        ? `https://example.invalid/synthetic-fixture/${input.versionLabel}`
        : `https://example.invalid/docs/${input.versionLabel}`,
      isSynthetic ? "SYNTHETIC_TEST_ONLY" : "FIRST_PARTY_LICENSED",
      "PLATFORM_SHARED",
      isSynthetic
        ? `license://synthetic-test-only/${input.versionLabel}`
        : `license://assumed-first-party/${input.versionLabel}`,
      input.licenseStatus ?? "AUTHORIZED",
      "APPROVED",
      "ACTIVE",
      "importer-a",
      "independent-reviewer",
      "2026-09-01T00:00:00.000Z",
      isSynthetic,
    ],
  );
}

it("ADOPT + audit + receipt in one transaction; replay after revoke stays non-usable", async () => {
  const sourceId = `src-${randomUUID()}`;
  const versionId = `ver-${randomUUID()}`;
  await insertVersion({
    versionId,
    sourceId,
    sourceKind: "PHARMACOPOEIA",
    versionLabel: `aci0482-${versionId}`,
    contentSha256: SHA,
  });
  const s = store();
  const adopt = await s.decide({
    operationId: `op-adopt-${versionId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-pg-1",
    catalogKind: "PLATFORM_PHARMACOPOEIA",
    sourceId,
    versionId,
    contentSha256: SHA,
    decision: "ADOPT",
    expectedStatus: "PENDING",
    expectedRevision: 0,
    applicability: "成人门诊参考（PG）",
    decisionNote: null,
    now: NOW,
  });
  expect(adopt.ok).toBe(true);
  if (!adopt.ok) return;
  expect(adopt.currentDecision.status).toBe("ADOPTED");
  expect(adopt.currentDecision.clinicalSuggestionsEnabled).toBe(false);

  const audit = await pool.query(
    `SELECT action, result FROM clinic_platform_source_adoption_audit
      WHERE tenant_id = $1 AND clinic_id = $2 AND version_id = $3
      ORDER BY created_at ASC`,
    ["ten-pg", "cli-pg-a", versionId],
  );
  expect(audit.rows.some((row) => row.action === "DECIDE")).toBe(true);

  const revoked = await s.decide({
    operationId: `op-revoke-${versionId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-pg-2",
    catalogKind: "PLATFORM_PHARMACOPOEIA",
    sourceId,
    versionId,
    contentSha256: SHA,
    decision: "REVOKE",
    expectedStatus: "ADOPTED",
    expectedRevision: 1,
    applicability: "撤回",
    decisionNote: null,
    now: NOW,
  });
  expect(revoked.ok).toBe(true);

  const replay = await s.decide({
    operationId: `op-adopt-${versionId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-pg-3",
    catalogKind: "PLATFORM_PHARMACOPOEIA",
    sourceId,
    versionId,
    contentSha256: SHA,
    decision: "ADOPT",
    expectedStatus: "PENDING",
    expectedRevision: 0,
    applicability: "成人门诊参考（PG）",
    decisionNote: null,
    now: NOW,
  });
  expect(replay.ok).toBe(true);
  if (!replay.ok) return;
  expect(replay.replayed).toBe(true);
  expect(replay.decisionReceipt.toStatus).toBe("ADOPTED");
  expect(replay.currentDecision.status).toBe("REVOKED");
  expect(replay.currentDecision.effectiveForClinic).toBe(false);
});

it("cross-clinic isolation and synthetic marker deny ADOPT; REJECT while expired", async () => {
  const sourceId = `src-${randomUUID()}`;
  const versionId = `ver-${randomUUID()}`;
  await insertVersion({
    versionId,
    sourceId,
    sourceKind: "CLASSIC",
    versionLabel: `aci0482-classic-${versionId}`,
    contentSha256: SHA,
    isSyntheticTestOnly: true,
  });
  const s = store();
  const denied = await s.decide({
    operationId: `op-synth-${versionId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-synth",
    catalogKind: "PLATFORM_CLASSIC",
    sourceId,
    versionId,
    contentSha256: SHA,
    decision: "ADOPT",
    expectedStatus: "PENDING",
    expectedRevision: 0,
    applicability: "不得合成纳入",
    decisionNote: null,
    now: NOW,
  });
  expect(denied).toMatchObject({
    ok: false,
    code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
  });

  const expiredId = `ver-exp-${randomUUID()}`;
  const expiredSource = `src-exp-${randomUUID()}`;
  await insertVersion({
    versionId: expiredId,
    sourceId: expiredSource,
    sourceKind: "OFFICIAL_GUIDANCE",
    versionLabel: `aci0482-expired-${expiredId}`,
    contentSha256: SHA,
    validUntil: "2026-01-01T00:00:00.000Z",
  });
  const rejected = await s.decide({
    operationId: `op-reject-${expiredId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-reject",
    catalogKind: "PLATFORM_OFFICIAL_GUIDANCE",
    sourceId: expiredSource,
    versionId: expiredId,
    contentSha256: SHA,
    decision: "REJECT",
    expectedStatus: "PENDING",
    expectedRevision: 0,
    applicability: "过期仍可拒绝",
    decisionNote: null,
    now: NOW,
  });
  expect(rejected.ok).toBe(true);

  const otherClinic = await s.listAdoptions({
    tenantId: "ten-pg",
    clinicId: "cli-pg-b",
    actorId: "doctor-2",
    correlationId: "corr-other",
    now: NOW,
  });
  expect(otherClinic.ok).toBe(true);
  if (!otherClinic.ok) return;
  expect(
    otherClinic.adoptions.some((item) => item.versionId === expiredId),
  ).toBe(false);
});

it("audit table rejects update/delete (append-only)", async () => {
  await expect(
    pool.query(`UPDATE clinic_platform_source_adoption_audit SET result = 'X'`),
  ).rejects.toThrow(/CLINIC_PLATFORM_SOURCE_ADOPTION_IMMUTABLE/);
  await expect(
    pool.query(`DELETE FROM clinic_platform_source_adoption_operation_receipt`),
  ).rejects.toThrow(/CLINIC_PLATFORM_SOURCE_ADOPTION_IMMUTABLE/);
});

async function insertProductVersion(input: {
  referenceId: string;
  versionId: string;
  versionLabel: string;
  contentSha256: string;
  identityHashNull?: boolean;
}) {
  await pool.query(
    `INSERT INTO platform_drug_reference (
       reference_id, approval_number, generic_name, dosage_form, strength,
       manufacturer, content_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (reference_id) DO NOTHING`,
    [
      input.referenceId,
      `合成准字-${input.referenceId}`,
      "合成通用名（测试）",
      "片剂",
      "10mg",
      "AI Clinic OS synthetic product fixture",
      input.identityHashNull === false ? input.contentSha256 : null,
    ],
  );
  await pool.query(
    `INSERT INTO platform_drug_instruction_version (
       version_id, reference_id, version_label, source_kind, instruction_text,
       content_sha256, source_uri, source_locator, license_kind, license_scope,
       license_reference, license_status, valid_until, review_status,
       publication_status, reviewed_by, reviewed_at, imported_by
     ) VALUES (
       $1,$2,$3,'PRODUCT_INSTRUCTION',$4,$5,$6,$7,'FIRST_PARTY_LICENSED',
       'PLATFORM_SHARED',$8,'AUTHORIZED',$9,'APPROVED','ACTIVE',$10,$11,$12
     )`,
    [
      input.versionId,
      input.referenceId,
      input.versionLabel,
      PRODUCT_BODY,
      input.contentSha256,
      `https://example.invalid/docs/${input.versionLabel}`,
      "ch.1/p.1",
      `license://assumed-first-party/${input.versionLabel}`,
      "2027-01-01T00:00:00.000Z",
      "independent-reviewer",
      "2026-09-01T00:00:00.000Z",
      "importer-a",
    ],
  );
}

it("product ADOPT with nullable identity hash; metadata list; REVOKE without current catalog", async () => {
  const referenceId = `ref-prod-${randomUUID()}`;
  const versionId = `ver-prod-${randomUUID()}`;
  await insertProductVersion({
    referenceId,
    versionId,
    versionLabel: `aci0484-${versionId}`,
    contentSha256: PRODUCT_SHA,
    identityHashNull: true,
  });
  const s = store();
  const listed = await s.listProductInstructionVersions({
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    correlationId: "corr-product-list",
    referenceId,
    now: NOW,
  });
  expect(listed.ok).toBe(true);
  if (!listed.ok) return;
  expect(listed.versions).toHaveLength(1);
  expect(listed.versions[0]?.versionId).toBe(versionId);
  expect(listed.versions[0]).not.toHaveProperty("instructionText");

  const adopted = await s.decide({
    operationId: `op-product-adopt-${versionId}`,
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-product-adopt",
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: referenceId,
    versionId,
    contentSha256: PRODUCT_SHA,
    decision: "ADOPT",
    expectedStatus: "PENDING",
    expectedRevision: 0,
    applicability: "合成产品说明书纳入（测试）",
    decisionNote: null,
    now: NOW,
  });
  expect(adopted.ok).toBe(true);
  if (!adopted.ok) return;
  expect(adopted.currentDecision.status).toBe("ADOPTED");
  expect(adopted.currentDecision.platformGate.ready).toBe(false);
  expect(adopted.currentDecision.clinicalSuggestionsEnabled).toBe(false);

  await pool.query(
    "ALTER TABLE platform_drug_instruction_version RENAME TO platform_drug_instruction_version_hidden",
  );
  try {
    const revoked = await s.decide({
      operationId: `op-product-revoke-${versionId}`,
      tenantId: "ten-pg",
      clinicId: "cli-pg-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-product-revoke",
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      sourceId: referenceId,
      versionId,
      contentSha256: PRODUCT_SHA,
      decision: "REVOKE",
      expectedStatus: "ADOPTED",
      expectedRevision: 1,
      applicability: "平台版本表不可用仍可撤回",
      decisionNote: null,
      now: NOW,
    });
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.currentDecision.status).toBe("REVOKED");
  } finally {
    await pool.query(
      "ALTER TABLE platform_drug_instruction_version_hidden RENAME TO platform_drug_instruction_version",
    );
  }
});

// Real PostgreSQL transaction recovery: optional catalog 42P01 must not leave
// the outer adoption tx aborted (25P02) so identified REJECT/REVOKE can finish.
it.each(["REJECT", "REVOKE"] as const)(
  "F01 %s proceeds when platform version table is unavailable in-transaction",
  async (decision) => {
    const sourceId = `src-f01-${randomUUID()}`;
    const versionId = `ver-f01-${randomUUID()}`;
    await insertVersion({
      sourceId,
      versionId,
      sourceKind: "PHARMACOPOEIA",
      versionLabel: `aci0482-f01-${versionId}`,
      contentSha256: SHA,
    });
    const base = {
      tenantId: "ten-pg",
      clinicId: "cli-pg-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: `corr-f01-${decision}`,
      catalogKind: "PLATFORM_PHARMACOPOEIA" as const,
      sourceId,
      versionId,
      contentSha256: SHA,
      decisionNote: null as string | null,
      now: NOW,
    };
    if (decision === "REVOKE") {
      const adopted = await store().decide({
        ...base,
        operationId: `op-f01-adopt-${versionId}`,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "F01 adopt before hide",
      });
      expect(adopted.ok).toBe(true);
    }
    await pool.query(
      "ALTER TABLE platform_knowledge_source_version RENAME TO platform_knowledge_source_version_hidden",
    );
    const errors: { sqlState: string }[] = [];
    const traced: TransactionalSqlExecutor = {
      query: (text, values) => db.query(text, values),
      transaction: (work) =>
        db.transaction((tx) =>
          work({
            query: async (text, values) => {
              try {
                return await tx.query(text, values);
              } catch (e) {
                errors.push({
                  sqlState: String((e as { code?: string }).code ?? "unknown"),
                });
                throw e;
              }
            },
          }),
        ),
    };
    try {
      const result = await store(traced).decide({
        ...base,
        operationId: `op-f01-${decision}-${versionId}`,
        decision,
        expectedStatus: decision === "REVOKE" ? "ADOPTED" : "PENDING",
        expectedRevision: decision === "REVOKE" ? 1 : 0,
        applicability: `F01 ${decision} while catalog hidden`,
      });
      expect(errors.some((item) => item.sqlState === "42P01")).toBe(true);
      expect(result).toMatchObject({ ok: true });
      if (result.ok) {
        expect(result.currentDecision.status).toBe(
          decision === "REVOKE" ? "REVOKED" : "REJECTED",
        );
        expect(result.currentDecision.effectiveForClinic).toBe(false);
      }
    } finally {
      await pool.query(
        "ALTER TABLE platform_knowledge_source_version_hidden RENAME TO platform_knowledge_source_version",
      );
    }
  },
);
