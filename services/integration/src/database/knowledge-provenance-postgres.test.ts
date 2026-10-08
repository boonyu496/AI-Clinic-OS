import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  SqlTransactionCommitUnknownError,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { buildApp } from "../app.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./knowledge-reference-catalog-repository.js";
import {
  reviewClinicKnowledgeRelease,
  publishClinicKnowledgeRelease,
} from "../domain/knowledge-review-entry.js";
import type { KnowledgeReleaseProvenance } from "../domain/knowledge-provenance.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeIngestionAuditRecord } from "../domain/knowledge-western-ingestion.js";

const connectionString = process.env.TEST_DATABASE_URL;
const suite = connectionString ? describe : describe.skip;
const scope = { tenantId: "ten_aci0327", clinicId: "cli_aci0327" };
const schema = `aci0327_source_${randomUUID().replaceAll("-", "")}`;
const product = {
  genericName: "TEST ONLY",
  approvalNumber: "TEST-0327",
  dosageForm: "TEST-FORM",
  strength: "TEST-STRENGTH",
  manufacturer: "TEST-FACTORY",
};
const proof: KnowledgeReleaseProvenance = {
  purpose: "STRUCTURED_DRUG_INSTRUCTION",
  sourceFileSha256: "b".repeat(64),
  sourceUrl: "https://licensed.example/test-only",
  versionLabel: "test-v1",
  licenseReference: "TEST ONLY RECEIPT",
  allowedUse: "clinic-scoped-structured-fields",
  productLinks: [product],
};
function audit(
  releaseId: string,
  overrides: Partial<KnowledgeIngestionAuditRecord> = {},
): KnowledgeIngestionAuditRecord {
  return {
    id: randomUUID(),
    ...scope,
    releaseId,
    actorId: "doctor-b",
    actorRole: "DOCTOR",
    eventType: "KNOWLEDGE_RELEASE_IMPORTED",
    correlationId: "aci0327-pg-test",
    datasetId: "TEST ONLY",
    contentSha256: "a".repeat(64),
    rowCount: 1,
    failureCode: null,
    recordedAt: "2026-10-08T00:00:00Z",
    ...overrides,
  };
}
suite(
  "ACI-0327 isolated PostgreSQL source, migration and audited instruction boundaries",
  () => {
    let admin: Pool;
    let pool: Pool;
    let db: PostgresSqlDatabase;
    let repo: PostgresKnowledgeReferenceCatalogRepository;
    const legacyId = randomUUID();
    let legacyBefore: unknown;
    beforeAll(async () => {
      const url = new URL(connectionString!);
      if (
        !["localhost", "127.0.0.1"].includes(url.hostname) ||
        !url.pathname.startsWith("/aci0327_")
      )
        throw new Error(
          "ACI-0327 test requires a dedicated local disposable database",
        );
      admin = new Pool({ connectionString });
      await admin.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString,
        options: `-c search_path=${schema},public`,
      });
      db = new PostgresSqlDatabase(pool);
      repo = new PostgresKnowledgeReferenceCatalogRepository(db);
      const migrations = new URL("../../migrations/", import.meta.url);
      const names = (await readdir(migrations))
        .filter((name) => name.endsWith(".sql"))
        .sort();
      for (const name of names) {
        if (name.startsWith("0078_")) {
          await db.query(
            `INSERT INTO knowledge_ingestion_release (id,tenant_id,clinic_id,dataset_id,source_kind,title,publisher,version_label,license_kind,content_sha256,row_count,status,review_status,imported_by)
          VALUES ($1,$2,$3,'legacy-test','OFFICIAL','TEST ONLY','TEST ONLY','v1','SYNTHETIC_TEST_ONLY',$4,1,'ACTIVE','APPROVED','legacy-importer')`,
            [legacyId, scope.tenantId, scope.clinicId, "c".repeat(64)],
          );
          legacyBefore = (
            await db.query(
              `SELECT id,source_kind,license_kind,status,review_status,content_sha256 FROM knowledge_ingestion_release WHERE id=$1`,
              [legacyId],
            )
          ).rows[0];
        }
        await db.query(await readFile(new URL(name, migrations), "utf8"), []);
      }
    }, 30000);
    afterAll(async () => {
      await pool?.end();
      if (admin) {
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        await admin.end();
      }
    });
    async function seed() {
      const releaseId = randomUUID();
      await repo.saveStagedRelease({
        release: {
          id: releaseId,
          ...scope,
          datasetId: `test-${releaseId.slice(0, 8)}`,
          sourceKind: "INTERNAL",
          licenseKind: "FIRST_PARTY_LICENSED",
          title: "TEST ONLY",
          publisher: "TEST ONLY",
          versionLabel: proof.versionLabel,
          sourceUrl: proof.sourceUrl,
          sourceRevision: `extract-sha256:${proof.sourceFileSha256}`,
          sourceProvenance: proof,
          contentSha256:
            releaseId.replaceAll("-", "") + releaseId.replaceAll("-", ""),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "importer",
          importedAt: "2026-10-08T00:00:00Z",
          isPatientRecord: false,
        },
        drugs: [
          {
            id: randomUUID(),
            ...scope,
            releaseId,
            drugType: "WESTERN",
            ...product,
            nedlCode: "TEST-CODE",
            pinyin: null,
            aliases: null,
            atcCode: null,
            dataSource: "LICENSED_STRUCTURED_FIELDS",
            reviewStatus: "DRAFT",
            isPatientRecord: false,
          },
        ],
        audit: audit(releaseId),
      });
      const instruction: StructuredDrugInstruction = {
        id: randomUUID(),
        ...scope,
        releaseId,
        drugCode: "TEST-CODE",
        ...product,
        sourceFileSha256: proof.sourceFileSha256,
        sourceUrl: proof.sourceUrl,
        versionLabel: proof.versionLabel,
        importedBy: "doctor-a",
        indications: [{ text: "TEST ONLY NOT MEDICAL CONTENT" }],
        contraindications: [],
        adultDosage: {
          doseAmount: "1",
          doseUnit: "mg",
          route: "oral",
          frequency: "once",
        },
        sourceName: "TEST ONLY",
        reviewStatus: "DRAFT",
      };
      return { releaseId, instruction };
    }
    it("migration preserves historical release bytes and keeps missing receipt unverified", async () => {
      const after = (
        await db.query(
          `SELECT id,source_kind,license_kind,status,review_status,content_sha256,source_provenance FROM knowledge_ingestion_release WHERE id=$1`,
          [legacyId],
        )
      ).rows[0] as Record<string, unknown>;
      const { source_provenance, ...oldFields } = after;
      expect(oldFields).toEqual(legacyBefore);
      expect(source_provenance).toBeNull();
      await expect(
        db.query(
          `UPDATE knowledge_ingestion_release SET source_provenance=$2::jsonb WHERE id=$1`,
          [legacyId, JSON.stringify(proof)],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });
    it("round trips source receipt and blocks wrong product or cross-scope before insertion", async () => {
      const { releaseId, instruction } = await seed();
      expect(
        (await repo.getRelease({ ...scope, releaseId }))?.sourceProvenance,
      ).toEqual(proof);
      await expect(
        repo.saveDrugInstructions({
          ...scope,
          releaseId,
          instructions: [{ ...instruction, strength: "OTHER" }],
          audit: audit(releaseId),
        }),
      ).rejects.toMatchObject({
        code: "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
      });
      await expect(
        repo.saveDrugInstructions({
          ...scope,
          releaseId,
          instructions: [{ ...instruction, clinicId: "cli_other" }],
          audit: audit(releaseId),
        }),
      ).rejects.toMatchObject({
        code: "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
      });
      expect(
        await repo.listDrugInstructionsByRelease({ ...scope, releaseId }),
      ).toHaveLength(0);
    });
    it("audit insert failure rolls back instruction data and review; self-review is rejected", async () => {
      const { releaseId, instruction } = await seed();
      const failing: TransactionalSqlExecutor = {
        query: (sql, params) => db.query(sql, params),
        transaction: (work) =>
          db.transaction((trx) =>
            work({
              query: (sql, params) => {
                if (sql.includes("INSERT INTO knowledge_ingestion_audit"))
                  throw new Error("TEST AUDIT FAILURE");
                return trx.query(sql, params);
              },
            }),
          ),
      };
      const failingRepo = new PostgresKnowledgeReferenceCatalogRepository(
        failing,
      );
      await expect(
        failingRepo.saveDrugInstructions({
          ...scope,
          releaseId,
          instructions: [instruction],
          audit: audit(releaseId),
        }),
      ).rejects.toThrow("TEST AUDIT FAILURE");
      expect(
        await repo.listDrugInstructionsByRelease({ ...scope, releaseId }),
      ).toHaveLength(0);
      await repo.saveDrugInstructions({
        ...scope,
        releaseId,
        instructions: [instruction],
        audit: audit(releaseId),
      });
      await expect(
        repo.reviewDrugInstruction({
          ...scope,
          releaseId,
          instructionId: instruction.id,
          reviewStatus: "APPROVED",
          audit: audit(releaseId, {
            actorId: "doctor-a",
            eventType: "KNOWLEDGE_RELEASE_APPROVED",
          }),
        }),
      ).rejects.toMatchObject({ code: "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN" });
      await expect(
        failingRepo.reviewDrugInstruction({
          ...scope,
          releaseId,
          instructionId: instruction.id,
          reviewStatus: "APPROVED",
          audit: audit(releaseId, { eventType: "KNOWLEDGE_RELEASE_APPROVED" }),
        }),
      ).rejects.toThrow("TEST AUDIT FAILURE");
      expect(
        (await repo.listDrugInstructionsByRelease({ ...scope, releaseId }))[0]
          ?.reviewStatus,
      ).toBe("DRAFT");
    });
    it("independent physician review publishes correctly mapped licensed reference; accepted instruction is immutable", async () => {
      const { releaseId, instruction } = await seed();
      await repo.saveDrugInstructions({
        ...scope,
        releaseId,
        instructions: [instruction],
        audit: audit(releaseId),
      });
      const reviewed = await repo.reviewDrugInstruction({
        ...scope,
        releaseId,
        instructionId: instruction.id,
        reviewStatus: "APPROVED",
        audit: audit(releaseId, {
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
          resourceId: instruction.id,
        }),
      });
      expect(reviewed.importedBy).toBe("doctor-a");
      expect(reviewed.reviewedBy).toBe("doctor-b");
      await expect(
        repo.saveDrugInstructions({
          ...scope,
          releaseId,
          instructions: [instruction],
          audit: audit(releaseId),
        }),
      ).rejects.toMatchObject({ code: "KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT" });
      const command = {
        ...scope,
        releaseId,
        actorId: "doctor-b",
        actorRole: "DOCTOR",
        correlationId: "test-0327",
        repository: repo,
      };
      expect(
        (
          await reviewClinicKnowledgeRelease({
            ...command,
            auditId: randomUUID(),
            reviewedAt: "2026-10-08T01:00:00Z",
            decision: "APPROVE",
          })
        ).ok,
      ).toBe(true);
      expect(
        (
          await publishClinicKnowledgeRelease({
            ...command,
            auditId: randomUUID(),
            publishedAt: "2026-10-08T02:00:00Z",
          })
        ).ok,
      ).toBe(true);
      const active = await repo.findActiveDrugInstruction({
        ...scope,
        drugCode: "TEST-CODE",
      });
      expect(active?.sourceFileSha256).toBe(proof.sourceFileSha256);
      expect(active?.manufacturer).toBe(product.manufacturer);
      expect(
        await repo.findActiveDrugInstruction({
          ...scope,
          clinicId: "cli_other",
          drugCode: "TEST-CODE",
        }),
      ).toBeNull();
      await expect(
        repo.saveDrugInstructions({
          ...scope,
          releaseId,
          instructions: [instruction],
          audit: audit(releaseId),
        }),
      ).rejects.toMatchObject({ code: "KNOWLEDGE_RELEASE_NOT_STAGED" });
    });
    it("actual committed PostgreSQL review with lost acknowledgement reconciles by original resource/audit key", async () => {
      const { releaseId, instruction } = await seed();
      await repo.saveDrugInstructions({
        ...scope,
        releaseId,
        instructions: [instruction],
        audit: audit(releaseId),
      });
      let commits = 0;
      const lostAck: TransactionalSqlExecutor = {
        query: (sql, params) => db.query(sql, params),
        transaction: async (work) => {
          await db.transaction(work);
          commits++;
          throw new SqlTransactionCommitUnknownError(
            new Error("TEST COMMIT ACK LOST"),
          );
        },
      };
      const app = buildApp({
        knowledgeReferenceCatalogRepository:
          new PostgresKnowledgeReferenceCatalogRepository(lostAck),
        principalResolver: {
          async resolve() {
            return {
              id: "doctor-b",
              roleAssignments: [{ ...scope, role: "DOCTOR", active: true }],
              clinicMemberships: [{ ...scope, active: true }],
              clinicalQualifications: [
                { ...scope, type: "PHYSICIAN", active: true },
              ],
            };
          },
        },
      });
      try {
        const auditId = randomUUID();
        const request = {
          method: "POST" as const,
          url: `/v1/knowledge/releases/${releaseId}/drug-instructions/review`,
          headers: {
            "x-tenant-id": scope.tenantId,
            "x-clinic-id": scope.clinicId,
          },
          payload: {
            instructionId: instruction.id,
            reviewStatus: "APPROVED",
            auditId,
          },
        };
        expect((await app.inject(request)).statusCode).toBe(200);
        expect((await app.inject(request)).statusCode).toBe(200);
        expect(commits).toBe(1);
        const receipts = (await repo.listAudits(scope)).filter(
          (row) => row.id === auditId,
        );
        expect(receipts).toHaveLength(1);
        expect(receipts[0]?.resourceId).toBe(instruction.id);
        expect(
          (await repo.listDrugInstructionsByRelease({ ...scope, releaseId }))[0]
            ?.reviewStatus,
        ).toBe("APPROVED");
      } finally {
        await app.close();
      }
    });
  },
);
