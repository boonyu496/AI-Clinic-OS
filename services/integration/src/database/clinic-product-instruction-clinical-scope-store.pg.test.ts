/**
 * Isolated real-PG evidence for ACI-0488 C2 clinical scope store.
 * Requires CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL on localhost; no skip-as-pass.
 * Synthetic fixture only — never labels fixture as real source rights.
 * Codex owns execution; this file is authored only.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { clinicalScopeInstructionStructuredContentSha256 } from "../domain/clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicProductInstructionClinicalScopeStore } from "./clinic-product-instruction-clinical-scope-store.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0488_${randomUUID().replaceAll("-", "")}`;
const RAW = "ACI0488_PG_SYNTHETIC_PRODUCT_BODY_NOT_REAL_SOURCE";
const SHA = createHash("sha256").update(RAW, "utf8").digest("hex");
const RELEASE_ID = randomUUID();
const INSTRUCTION_ID = randomUUID();
const DRUG_ID = randomUUID();
const NOW = new Date("2026-10-21T12:00:00.000Z");
const REVIEWED_BY = "independent-reviewer";
const REVIEWED_AT = NOW.toISOString();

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
    "0087_clinic_platform_source_adoption.sql",
    "0088_clinic_platform_product_instruction_adoption.sql",
    "0089_clinic_instruction_origin_mapping.sql",
    "0090_clinic_product_instruction_clinical_scope.sql",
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
       $1,'ten-a','cli-a','dataset-aci0488','INTERNAL','假设授权说明书包','假设出版方',
       'aci0488-v1','FIRST_PARTY_LICENSED',$2,1,'ACTIVE','APPROVED',
       'importer-a',$3,$4,$3,
       'https://example.invalid/docs/product-v1',$5::jsonb
     )`,
    [
      RELEASE_ID,
      "b".repeat(64),
      NOW.toISOString(),
      REVIEWED_BY,
      JSON.stringify({
        purpose: "STRUCTURED_DRUG_INSTRUCTION",
        sourceFileSha256: SHA,
        sourceUrl: "https://example.invalid/docs/product-v1",
        versionLabel: "aci0488-v1",
        licenseReference: "license://assumed/v1",
        allowedUse: "clinic-scoped-structured-fields",
        productLinks: [
          {
            genericName: "假设通用名（单元测试）",
            approvalNumber: "合成准字-aci0488-ref-product-1",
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
       '合成准字-aci0488-ref-product-1','片剂','10mg','假设生产企业（单元测试）','fixture','APPROVED'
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
       '合成准字-aci0488-ref-product-1','片剂','10mg','假设生产企业（单元测试）',
       '[{"text":"假设适应证","icd10Code":"J06.9"},{"text":"备选","icd10Code":"J00"}]'::jsonb,
       '[]'::jsonb,
       '{"doseAmount":"1","doseUnit":"mg","route":"oral","frequency":"bid"}'::jsonb,
       '假设说明书','https://example.invalid/docs/product-v1','aci0488-v1',
       'APPROVED',$4,'importer-a',$5,$6
     )`,
    [INSTRUCTION_ID, RELEASE_ID, DRUG_ID, SHA, REVIEWED_BY, REVIEWED_AT],
  );
  await pool.query(
    `INSERT INTO platform_drug_reference (
       reference_id, approval_number, generic_name, dosage_form, strength,
       manufacturer, content_sha256
     ) VALUES (
       'ref-product-1','合成准字-aci0488-ref-product-1','假设通用名（单元测试）',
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
       'ver-product-1','ref-product-1','aci0488-v1','PRODUCT_INSTRUCTION',$1,
       $2,'https://example.invalid/docs/product-v1','ch.1','FIRST_PARTY_LICENSED',
       'PLATFORM_SHARED','license://assumed/v1','AUTHORIZED','2027-01-01T00:00:00.000Z',
       'APPROVED','ACTIVE',$3,$4,'importer-a'
     )`,
    [RAW, SHA, REVIEWED_BY, REVIEWED_AT],
  );
  await pool.query(
    `INSERT INTO clinic_instruction_origin_mapping (
       tenant_id, clinic_id, knowledge_release_id, instruction_id, status,
       revision, catalog_kind, source_id, version_id, content_sha256,
       practitioner_reference, actor_id, decided_at, correlation_id
     ) VALUES (
       'ten-a','cli-a',$1,$2,'BOUND',1,'PLATFORM_PRODUCT_INSTRUCTION',
       'ref-product-1','ver-product-1',$3,
       'PractitionerRole/doctor-1','doctor-1',$4,'corr-map'
     )`,
    [RELEASE_ID, INSTRUCTION_ID, SHA, NOW.toISOString()],
  );
  await pool.query(
    `INSERT INTO clinic_platform_source_adoption (
       tenant_id, clinic_id, catalog_kind, source_id, version_id, content_sha256,
       status, revision, applicability, practitioner_reference, actor_id,
       decided_at, correlation_id
     ) VALUES (
       'ten-a','cli-a','PLATFORM_PRODUCT_INSTRUCTION','ref-product-1','ver-product-1',$1,
       'ADOPTED',1,'成人门诊参考','PractitionerRole/doctor-1','doctor-1',$2,'corr-adopt'
     )`,
    [SHA, NOW.toISOString()],
  );
});

afterAll(async () => {
  await pool?.end();
});

function store(database: TransactionalSqlExecutor = db) {
  return new PostgresClinicProductInstructionClinicalScopeStore(database);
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

function liveInstruction(): StructuredDrugInstruction {
  return {
    id: INSTRUCTION_ID,
    releaseId: RELEASE_ID,
    tenantId: "ten-a",
    clinicId: "cli-a",
    drugCode: DRUG_ID,
    genericName: "假设通用名（单元测试）",
    approvalNumber: "合成准字-aci0488-ref-product-1",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
    sourceFileSha256: SHA,
    importedBy: "importer-a",
    reviewedBy: REVIEWED_BY,
    reviewedAt: REVIEWED_AT,
    indications: [
      { text: "假设适应证", icd10Code: "J06.9" },
      { text: "备选", icd10Code: "J00" },
    ],
    contraindications: [],
    adultDosage: {
      doseAmount: "1",
      doseUnit: "mg",
      route: "oral",
      frequency: "bid",
    },
    sourceName: "假设说明书",
    sourceUrl: "https://example.invalid/docs/product-v1",
    versionLabel: "aci0488-v1",
    reviewStatus: "APPROVED",
  };
}

async function countDecideArtifacts(instructionId: string) {
  const audit = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM clinic_product_instruction_clinical_scope_audit
      WHERE instruction_id = $1 AND action = 'DECIDE'`,
    [instructionId],
  );
  const receipts = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM clinic_product_instruction_clinical_scope_operation_receipt
      WHERE result_json->'decisionReceipt'->>'instructionId' = $1`,
    [instructionId],
  );
  const current = await pool.query<{ revision: number; status: string }>(
    `SELECT revision, status
       FROM clinic_product_instruction_clinical_scope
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

it("CONFIRM/CAS/replay/REVOKE with fresh projection; unsupported ICD denied", async () => {
  const scopeStore = store(rowsOnlyDb(db));
  const digest =
    clinicalScopeInstructionStructuredContentSha256(liveInstruction());

  const confirm = await scopeStore.decide({
    operationId: "op-scope-1",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-1",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    expectedMappingRevision: 1,
    expectedInstructionStructuredContentSha256: digest,
    expectedReviewedBy: REVIEWED_BY,
    expectedReviewedAt: REVIEWED_AT,
    indicationIcd10Codes: ["j06.9"],
    now: NOW,
  });
  expect(confirm.ok).toBe(true);
  if (!confirm.ok) return;
  expect(confirm.currentScope.status).toBe("CONFIRMED");
  expect(confirm.currentScope.clinicalSuggestionsEnabled).toBe(false);
  expect(confirm.currentScope.effectiveForClinic).toBe(true);
  expect(confirm.currentScope.indicationIcd10Codes).toEqual(["J06.9"]);

  const cas = await scopeStore.decide({
    operationId: "op-scope-cas",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-2",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    expectedMappingRevision: 1,
    expectedInstructionStructuredContentSha256: digest,
    expectedReviewedBy: REVIEWED_BY,
    expectedReviewedAt: REVIEWED_AT,
    indicationIcd10Codes: ["J06.9"],
    now: NOW,
  });
  expect(cas).toMatchObject({
    ok: false,
    code: "CLINICAL_SCOPE_CAS_CONFLICT",
  });
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toMatchObject({
    audits: 1,
    receipts: 1,
    revision: 1,
    status: "CONFIRMED",
  });

  const replay = await scopeStore.decide({
    operationId: "op-scope-1",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-3",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 0,
    expectedMappingRevision: 1,
    expectedInstructionStructuredContentSha256: digest,
    expectedReviewedBy: REVIEWED_BY,
    expectedReviewedAt: REVIEWED_AT,
    indicationIcd10Codes: ["j06.9"],
    now: NOW,
  });
  expect(replay.ok).toBe(true);
  if (!replay.ok) return;
  expect(replay.replayed).toBe(true);
  expect(replay.currentScope.status).toBe("CONFIRMED");

  const badIcd = await scopeStore.decide({
    operationId: "op-scope-bad-icd",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-4",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 1,
    expectedMappingRevision: 1,
    expectedInstructionStructuredContentSha256: digest,
    expectedReviewedBy: REVIEWED_BY,
    expectedReviewedAt: REVIEWED_AT,
    indicationIcd10Codes: ["Z99.9"],
    now: NOW,
  });
  expect(badIcd).toMatchObject({
    ok: false,
    code: "CLINICAL_SCOPE_INDICATION_NOT_SUPPORTED",
  });

  const revoked = await scopeStore.decide({
    operationId: "op-scope-revoke",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-5",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "REVOKE",
    expectedRevision: 1,
    expectedMappingRevision: null,
    expectedInstructionStructuredContentSha256: null,
    expectedReviewedBy: null,
    expectedReviewedAt: null,
    indicationIcd10Codes: null,
    now: NOW,
  });
  expect(revoked.ok).toBe(true);
  if (!revoked.ok) return;
  expect(revoked.currentScope.status).toBe("REVOKED");
  expect(revoked.currentScope.effectiveForClinic).toBe(false);
  expect(revoked.currentScope.revision).toBe(2);
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toEqual({
    audits: 2,
    receipts: 2,
    revision: 2,
    status: "REVOKED",
  });

  const getAfter = await scopeStore.getScope({
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    correlationId: "corr-read",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    now: NOW,
  });
  expect(getAfter.ok).toBe(true);
  if (!getAfter.ok) return;
  expect(getAfter.scope.status).toBe("REVOKED");
  expect(getAfter.scope.effectiveForClinic).toBe(false);
  expect(getAfter.authoritySnapshot?.adoptionEffectiveForClinic).toBe(true);
});

it("rejected live release makes CONFIRMED scope ineffective on getScope", async () => {
  const url = process.env.CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL;
  if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error(
      "Explicit isolated localhost PG required; no skipped evidence",
    );
  }
  const digest =
    clinicalScopeInstructionStructuredContentSha256(liveInstruction());
  const scopeStore = store(rowsOnlyDb(db));
  // Prior suite left REVOKED@revision 2; reconfirm then invalidate release review.
  const confirm = await scopeStore.decide({
    operationId: `op-scope-reject-release-${randomUUID()}`,
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-reject-release",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    decision: "CONFIRM",
    expectedRevision: 2,
    expectedMappingRevision: 1,
    expectedInstructionStructuredContentSha256: digest,
    expectedReviewedBy: REVIEWED_BY,
    expectedReviewedAt: REVIEWED_AT,
    indicationIcd10Codes: ["J06.9"],
    now: NOW,
  });
  expect(confirm).toMatchObject({
    ok: true,
    currentScope: {
      status: "CONFIRMED",
      revision: 3,
      effectiveForClinic: true,
    },
  });
  await pool.query(
    `UPDATE knowledge_ingestion_release SET review_status = $1 WHERE id = $2`,
    ["REJECTED", RELEASE_ID],
  );
  const view = await scopeStore.getScope({
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    correlationId: "corr-reject-read",
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_ID,
    now: NOW,
  });
  expect(view).toMatchObject({
    ok: true,
    scope: { status: "CONFIRMED", effectiveForClinic: false },
  });
  await pool.query(
    `UPDATE knowledge_ingestion_release SET review_status = $1 WHERE id = $2`,
    ["APPROVED", RELEASE_ID],
  );
});

it("audit insertion fault rejects and rolls back scope plus receipt", async () => {
  const url = process.env.CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL;
  if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error(
      "Explicit isolated localhost PG required; no skipped evidence",
    );
  }
  const digest =
    clinicalScopeInstructionStructuredContentSha256(liveInstruction());
  const before = await countDecideArtifacts(INSTRUCTION_ID);
  const failDb: TransactionalSqlExecutor = {
    query: db.query.bind(db),
    transaction: (work) =>
      db.transaction((sql) =>
        work({
          query: async <Row>(text: string, values: readonly unknown[] = []) => {
            if (
              text.includes(
                "INSERT INTO clinic_product_instruction_clinical_scope_audit",
              )
            ) {
              throw new Error("synthetic audit fault");
            }
            return sql.query<Row>(text, values);
          },
        }),
      ),
  };
  const failingStore = new PostgresClinicProductInstructionClinicalScopeStore(
    failDb,
  );
  await expect(
    failingStore.decide({
      operationId: `op-scope-audit-fault-${randomUUID()}`,
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      practitionerReference: "PractitionerRole/doctor-1",
      correlationId: "corr-audit-fault",
      knowledgeReleaseId: RELEASE_ID,
      instructionId: INSTRUCTION_ID,
      decision: "REVOKE",
      expectedRevision: 3,
      expectedMappingRevision: null,
      expectedInstructionStructuredContentSha256: null,
      expectedReviewedBy: null,
      expectedReviewedAt: null,
      indicationIcd10Codes: null,
      now: NOW,
    }),
  ).rejects.toThrow(/synthetic audit fault/);
  expect(await countDecideArtifacts(INSTRUCTION_ID)).toEqual(before);
  void digest;
});
