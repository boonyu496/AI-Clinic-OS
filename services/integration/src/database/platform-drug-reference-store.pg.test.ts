/**
 * Isolated real-PG evidence gate for ACI-0478.
 * Requires PLATFORM_DRUG_REFERENCE_TEST_DATABASE_URL on localhost; no skip-as-pass.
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
import { PostgresPlatformDrugReferenceStore } from "./platform-drug-reference-store.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0478_${randomUUID().replaceAll("-", "")}`;

beforeAll(async () => {
  const url = process.env.PLATFORM_DRUG_REFERENCE_TEST_DATABASE_URL;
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
});

afterAll(async () => {
  await pool?.end();
});

function store(database: TransactionalSqlExecutor = db) {
  return new PostgresPlatformDrugReferenceStore(database);
}

it("persists call+audit atomically and keeps seeded identities as non-clinical drafts", async () => {
  const repository = store();
  const listed = await repository.list();
  expect(listed).toHaveLength(31);
  expect(
    listed.every(
      (item) =>
        item.publicationStatus === "DRAFT" && item.instructionText === null,
    ),
  ).toBe(true);

  const first = await repository.recordCall({
    operationId: `op-${randomUUID()}`,
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-pg",
    practitionerId: "PractitionerRole/doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    encounterId: "enc-pg-1",
    correlationId: `corr-${randomUUID()}`,
    readAt: "2026-10-20T16:00:00.000Z",
  });
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  expect(first.clinicallyUsable).toBe(false);
  expect(first.replayed).toBe(false);

  const overlay = await repository.saveOverlay({
    operationId: `ov-${randomUUID()}`,
    overlayId: "ten-pg|cli-pg-a|DRAFT-81005944F111",
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    indication: "本诊所适应证",
    dose: "本诊所剂量",
    route: "静脉注射",
    correlationId: `corr-${randomUUID()}`,
  });
  expect(overlay.ok).toBe(true);

  const hidden = await repository.readOverlay({
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-b",
    actorId: "doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    correlationId: `corr-${randomUUID()}`,
    operationId: `or-${randomUUID()}`,
  });
  expect(hidden.ok).toBe(false);
});

it("F06: ACTIVE flags without source/reviewer/license provenance stay non-clinical", async () => {
  const body = "不应临床可用正文";
  const sha = createHash("sha256").update(body, "utf8").digest("hex");
  await pool.query(
    `INSERT INTO platform_drug_instruction_version (
       version_id, reference_id, version_label, source_kind, instruction_text,
       content_sha256, source_uri, source_locator, license_kind, license_scope,
       license_reference, license_status, valid_until, review_status,
       publication_status, reviewed_by, reviewed_at, imported_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      `ver-f06-${randomUUID()}`,
      "DRAFT-81005944F111",
      "f06-v1",
      "PRODUCT_INSTRUCTION",
      body,
      sha,
      "https://example.invalid/label/f06",
      "p.1",
      "FIRST_PARTY_LICENSED",
      "CLINIC_ONLY",
      "license://clinic-only/f06",
      "AUTHORIZED",
      null,
      "APPROVED",
      "ACTIVE",
      "reviewer-physician",
      "2026-10-01T00:00:00.000Z",
      "ingest-adapter",
    ],
  );
  const result = await store().recordCall({
    operationId: `op-f06-${randomUUID()}`,
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-f06",
    actorId: "doctor-pg",
    practitionerId: "PractitionerRole/doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    encounterId: "enc-pg-f06",
    correlationId: `corr-${randomUUID()}`,
    readAt: "2026-10-20T16:00:00.000Z",
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.clinicallyUsable).toBe(false);
});

it("F11: mismatched UTF8 body digest stays non-clinical on real PG", async () => {
  const body = "PG_HASH_MISMATCH_BODY_NOT_MEDICAL";
  const wrongSha = createHash("sha256")
    .update("DIFFERENT REVIEW BODY", "utf8")
    .digest("hex");
  await pool.query(
    `INSERT INTO platform_drug_instruction_version (
       version_id, reference_id, version_label, source_kind, instruction_text,
       content_sha256, source_uri, source_locator, license_kind, license_scope,
       license_reference, license_status, valid_until, review_status,
       publication_status, reviewed_by, reviewed_at, imported_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      `ver-f11-${randomUUID()}`,
      "DRAFT-81005944F111",
      "f11-hash-mismatch",
      "PRODUCT_INSTRUCTION",
      body,
      wrongSha,
      "https://example.invalid/label/f11",
      "p.12 §3",
      "FIRST_PARTY_LICENSED",
      "PLATFORM_SHARED",
      "license://platform-shared/f11",
      "AUTHORIZED",
      "2099-01-01T00:00:00.000Z",
      "APPROVED",
      "ACTIVE",
      "reviewer-physician",
      "2026-10-01T00:00:00.000Z",
      "ingest-adapter",
    ],
  );
  const result = await store().recordCall({
    operationId: `op-f11-${randomUUID()}`,
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-f11",
    actorId: "doctor-pg",
    practitionerId: "PractitionerRole/doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    encounterId: "enc-pg-f11",
    correlationId: `corr-${randomUUID()}`,
    readAt: "2026-10-20T16:00:00.000Z",
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.clinicallyUsable).toBe(false);
});

