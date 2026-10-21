/**
 * Isolated real-PG evidence for ACI-0486 C1 instruction origin mapping.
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
import { PostgresClinicInstructionOriginMappingStore } from "./clinic-instruction-origin-mapping-store.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0486_${randomUUID().replaceAll("-", "")}`;
const RAW = "ACI0486_PG_SYNTHETIC_PRODUCT_BODY_NOT_REAL_SOURCE";
const SHA = createHash("sha256").update(RAW, "utf8").digest("hex");
const RELEASE_ID = randomUUID();
const INSTRUCTION_ID = randomUUID();
const DRUG_ID = randomUUID();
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
  for (const file of [
    "0037_knowledge_source_catalog.sql",
    "0048_knowledge_reference_catalog.sql",
    "0058_knowledge_official_public_notice_license.sql",
    "0059_knowledge_reference_drug_instruction.sql",
    "0078_knowledge_release_provenance.sql",
    "0081_platform_drug_reference.sql",
    "0082_platform_drug_reference_audit.sql",
    "0083_platform_drug_instruction_versions.sql",
    "0084_platform_drug_instruction_eligibility.sql",
    "0085_platform_drug_instruction_license_scope.sql",
    "0089_clinic_instruction_origin_mapping.sql",
  ]) {
    await pool.query(
      await readFile(
        new URL(`../../migrations/${file}`, import.meta.url),
        "utf8",
      ),
    );
  }

  await pool.query(
    `INSERT INTO knowledge_ingestion_release (
       id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
       version_label, license_kind, content_sha256, row_count, status,
       review_status, imported_by, imported_at, reviewed_by, reviewed_at,
       source_url, source_provenance
     ) VALUES (
       $1,'ten-a','cli-a','dataset-aci0486','INTERNAL','假设授权说明书包','假设出版方',
       'aci0486-v1','FIRST_PARTY_LICENSED',$2,1,'ACTIVE','APPROVED',
       'importer-a',$3,'independent-reviewer',$3,
       'https://example.invalid/docs/product-v1',$4::jsonb
     )`,
    [
      RELEASE_ID,
      "b".repeat(64),
      NOW.toISOString(),
      JSON.stringify({
        purpose: "STRUCTURED_DRUG_INSTRUCTION",
        sourceFileSha256: SHA,
        sourceUrl: "https://example.invalid/docs/product-v1",
        versionLabel: "aci0486-v1",
        licenseReference: "license://assumed/v1",
        allowedUse: "clinic-scoped-structured-fields",
        productLinks: [
          {
            genericName: "假设通用名（单元测试）",
            approvalNumber: "合成准字-aci0486-ref-product-1",
            dosageForm: "片剂",
            strength: "10mg",
            manufacturer: "假设生产企业（单元测试）",
          },
        ],
      }),
    ],
  );
  await pool.query(
    `INSERT INTO knowledge_reference_drug (
       id, release_id, tenant_id, clinic_id, drug_type, generic_name,
       approval_number, dosage_form, strength, manufacturer, data_source,
       review_status
     ) VALUES (
       $1,$2,'ten-a','cli-a','WESTERN','假设通用名（单元测试）',
       '合成准字-aci0486-ref-product-1','片剂','10mg','假设生产企业（单元测试）','fixture','APPROVED'
     )`,
    [DRUG_ID, RELEASE_ID],
  );
  await pool.query(
    `INSERT INTO knowledge_reference_drug_instruction (
       id, release_id, tenant_id, clinic_id, drug_code, generic_name,
       approval_number, dosage_form, strength, manufacturer, indications,
       contraindications, adult_dosage, source_name, source_url, version_label,
       review_status, source_file_sha256, imported_by, reviewed_by, reviewed_at
     ) VALUES (
       $1,$2,'ten-a','cli-a',$3,'假设通用名（单元测试）',
       '合成准字-aci0486-ref-product-1','片剂','10mg','假设生产企业（单元测试）',
       '[{"text":"假设适应证"}]'::jsonb,'[]'::jsonb,
       '{"doseAmount":"1","doseUnit":"mg","route":"oral","frequency":"bid"}'::jsonb,
       '假设说明书','https://example.invalid/docs/product-v1','aci0486-v1',
       'APPROVED',$4,'importer-a','independent-reviewer',$5
     )`,
    [INSTRUCTION_ID, RELEASE_ID, DRUG_ID, SHA, NOW.toISOString()],
  );
  await pool.query(
    `INSERT INTO platform_drug_reference (
       reference_id, approval_number, generic_name, dosage_form, strength,
       manufacturer, content_sha256
     ) VALUES (
       'ref-product-1','合成准字-aci0486-ref-product-1','假设通用名（单元测试）',
       '片剂','10mg','假设生产企业（单元测试）',NULL
     )`,
  );
  await pool.query(
    `INSERT INTO platform_drug_instruction_version (
       version_id, reference_id, version_label, source_kind, instruction_text,
       content_sha256, source_uri, source_locator, license_kind, license_scope,
       license_reference, license_status, valid_until, review_status,
       publication_status, reviewed_by, reviewed_at, imported_by
     ) VALUES (
       'ver-product-1','ref-product-1','aci0486-v1','PRODUCT_INSTRUCTION',$1,
       $2,'https://example.invalid/docs/product-v1','ch.1','FIRST_PARTY_LICENSED',
       'PLATFORM_SHARED','license://assumed/v1','AUTHORIZED','2027-01-01T00:00:00.000Z',
       'APPROVED','ACTIVE','independent-reviewer',$3,'importer-a'
     )`,
    [RAW, SHA, NOW.toISOString()],
  );
});

afterAll(async () => {
  await pool?.end();
});

function store(database: TransactionalSqlExecutor = db) {
  return new PostgresClinicInstructionOriginMappingStore(database);
}

/** Rows-only adapter: strips undeclared rowCount so CAS must use RETURNING.rows. */
function rowsOnlyDb(inner: TransactionalSqlExecutor): TransactionalSqlExecutor {
  return {
    query: async <Row>(text: string, values: readonly unknown[] = []) => ({
      rows: (await inner.query<Row>(text, values)).rows,
    }),
    transaction: (work) =>
      inner.transaction((sql) =>
        work({
          query: async <Row>(
            text: string,
            values: readonly unknown[] = [],
          ) => ({
            rows: (await sql.query<Row>(text, values)).rows,
          }),
        }),
      ),
  };
}

async function countDecideArtifacts(instructionId: string) {
  const audit = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM clinic_instruction_origin_mapping_audit
      WHERE instruction_id = $1 AND action = 'DECIDE'`,
    [instructionId],
  );
  const receipts = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM clinic_instruction_origin_mapping_operation_receipt
      WHERE result_json->'decisionReceipt'->>'instructionId' = $1`,
    [instructionId],
  );
  const current = await pool.query<{ revision: number; status: string }>(
    `SELECT revision, status
       FROM clinic_instruction_origin_mapping
      WHERE instruction_id = $1 AND tenant_id = $2 AND clinic_id = $3`,
    [instructionId, "ten-a", "cli-a"],
  );
  return {
    audits: audit.rows[0]?.n ?? 0,
    receipts: receipts.rows[0]?.n ?? 0,
    revision: current.rows[0]?.revision,
    status: current.rows[0]?.status,
  };
}

it("CONFIRM/CAS/replay/REVOKE with fresh projection; hash mismatch denied", async () => {
  const mappingStore = store(rowsOnlyDb(db));
  const confirm = await mappingStore.decide({
    operationId: "op-map-1",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-1",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    now: NOW,
  });
  expect(confirm.ok).toBe(true);
  if (!confirm.ok) return;
  expect(confirm.currentMapping.status).toBe("BOUND");
  expect(confirm.currentMapping.clinicalSuggestionsEnabled).toBe(false);
  expect(confirm.currentMapping.currentlyEffective).toBe(true);

  const cas = await mappingStore.decide({
    operationId: "op-map-cas",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-2",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    now: NOW,
  });
  expect(cas).toMatchObject({
    ok: false,
    code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
  });
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toMatchObject({
    audits: 1,
    receipts: 1,
    revision: 1,
    status: "BOUND",
  });

  const replay = await mappingStore.decide({
    operationId: "op-map-1",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-3",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    now: NOW,
  });
  expect(replay.ok).toBe(true);
  if (!replay.ok) return;
  expect(replay.replayed).toBe(true);
  expect(replay.currentMapping.status).toBe("BOUND");

  const mismatch = await mappingStore.decide({
    operationId: "op-map-bad-hash",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-4",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 1,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: "c".repeat(64),
    now: NOW,
  });
  expect(mismatch.ok).toBe(false);

  const revoked = await mappingStore.decide({
    operationId: "op-map-revoke",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-5",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "REVOKE",
    expectedRevision: 1,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    now: NOW,
  });
  expect(revoked.ok).toBe(true);
  if (!revoked.ok) return;
  expect(revoked.currentMapping.status).toBe("REVOKED");
  expect(revoked.currentMapping.currentlyEffective).toBe(false);
  expect(revoked.currentMapping.revision).toBe(2);
  // Successful CONFIRM+REVOKE under rows-only adapter: 2 DECIDE audits + 2 receipts.
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toEqual({
    audits: 2,
    receipts: 2,
    revision: 2,
    status: "REVOKED",
  });

  const staleAfterRevoke = await mappingStore.decide({
    operationId: "op-map-stale-after-revoke",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-6",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "REVOKE",
    expectedRevision: 1,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    now: NOW,
  });
  expect(staleAfterRevoke).toMatchObject({
    ok: false,
    code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
  });
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toEqual({
    audits: 2,
    receipts: 2,
    revision: 2,
    status: "REVOKED",
  });
});
