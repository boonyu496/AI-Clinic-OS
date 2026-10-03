import { afterAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { KnowledgeClinicFormulaGuardError } from "../domain/knowledge-clinic-formula.js";
import {
  PostgresSqlDatabase,
  type SqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./knowledge-reference-catalog-repository.js";

const describeWithPostgres = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describe("Postgres clinic formula authoring locks", () => {
  it("locks medical profile and herb sources before inserting the formula", async () => {
    const statements: string[] = [];
    const query = vi.fn(async (sql: string) => {
      statements.push(String(sql));
      if (String(sql).includes("clinic_medical_profile")) {
        return { rows: [{ medicine_type: "TCM" }] };
      }
      if (String(sql).includes("knowledge_reference_drug")) {
        return {
          rows: [
            {
              id: "herb-1",
              release_id: "rel-herb",
              generic_name: "合成示范饮片",
              drug_type: "TCM_HERB",
              nedl_code: "HERB-001",
              review_status: "APPROVED",
              version_label: "wp22-v1",
              status: "ACTIVE",
              release_review_status: "APPROVED",
            },
          ],
        };
      }
      return { rows: [] };
    });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });
    await expect(
      repository.saveClinicAuthoredFormula({
        release: {
          id: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          datasetId: "clinic.formula.CLINIC-COLD",
          sourceKind: "INTERNAL",
          title: "本诊所经验方",
          publisher: "本诊所",
          versionLabel: "clinic-authored-v1",
          licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "a".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "doctor-1",
          importedAt: "2026-09-18T00:00:00.000Z",
          isPatientRecord: false,
        },
        formula: {
          id: "formula-1",
          releaseId: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          formulaCode: "CLINIC-COLD",
          formulaName: "本诊所感冒方",
          formulaPinyin: null,
          aliases: ["CLINIC-COLD"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: [
            {
              herbCode: "HERB-001",
              role: "JUN",
              sourceReleaseId: "rel-herb",
              sourceRowId: "herb-1",
              sourceVersionLabel: "wp22-v1",
            },
          ],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
        },
        audit: {
          id: "audit-1",
          tenantId: "ten_a",
          clinicId: "cli_a",
          eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
          releaseId: "rel-formula",
          actorId: "doctor-1",
          actorRole: "DOCTOR",
          correlationId: "corr-1",
          datasetId: "clinic.formula.CLINIC-COLD",
          contentSha256: "a".repeat(64),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-18T00:00:00.000Z",
        },
        payloadHash: "a".repeat(64),
        actorId: "doctor-1",
        herbSources: [
          {
            code: "HERB-001",
            displayName: "合成示范饮片",
            sourceReleaseId: "rel-herb",
            sourceRowId: "herb-1",
            sourceVersionLabel: "wp22-v1",
          },
        ],
        readMedicineType: async () => ({
          configured: true,
          medicineType: "WESTERN",
        }),
      }),
    ).resolves.toEqual({ replayed: false });
    expect(
      statements.some((sql) => sql.includes("clinic_medical_profile")),
    ).toBe(true);
    expect(statements.some((sql) => sql.includes("FOR UPDATE"))).toBe(true);
    const profileIndex = statements.findIndex((sql) =>
      sql.includes("clinic_medical_profile"),
    );
    const insertIndex = statements.findIndex((sql) =>
      sql.includes("INSERT INTO knowledge_ingestion_release"),
    );
    expect(profileIndex).toBeGreaterThanOrEqual(0);
    expect(insertIndex).toBeGreaterThan(profileIndex);
    const lockIndex = statements.findIndex((sql) =>
      sql.includes("knowledge_clinic_catalog_lock"),
    );
    const identityIndex = statements.findIndex((sql) =>
      sql.includes("nedl_code = ANY"),
    );
    expect(lockIndex).toBeGreaterThanOrEqual(0);
    expect(lockIndex).toBeLessThan(profileIndex);
    expect(identityIndex).toBeGreaterThan(lockIndex);
    expect(identityIndex).toBeLessThan(insertIndex);
  });

  it("rejects a western profile discovered inside the save transaction", async () => {
    const query = vi.fn(async (sql: string) => {
      if (String(sql).includes("clinic_medical_profile")) {
        return { rows: [{ medicine_type: "WESTERN" }] };
      }
      return { rows: [] };
    });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });
    await expect(
      repository.saveClinicAuthoredFormula({
        release: {
          id: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          datasetId: "clinic.formula.CLINIC-COLD",
          sourceKind: "INTERNAL",
          title: "本诊所经验方",
          publisher: "本诊所",
          versionLabel: "clinic-authored-v1",
          licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "a".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "doctor-1",
          importedAt: "2026-09-18T00:00:00.000Z",
          isPatientRecord: false,
        },
        formula: {
          id: "formula-1",
          releaseId: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          formulaCode: "CLINIC-COLD",
          formulaName: "本诊所感冒方",
          formulaPinyin: null,
          aliases: ["CLINIC-COLD"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: [],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
        },
        audit: {
          id: "audit-1",
          tenantId: "ten_a",
          clinicId: "cli_a",
          eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
          releaseId: "rel-formula",
          actorId: "doctor-1",
          actorRole: "DOCTOR",
          correlationId: "corr-1",
          datasetId: "clinic.formula.CLINIC-COLD",
          contentSha256: "a".repeat(64),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-18T00:00:00.000Z",
        },
        payloadHash: "a".repeat(64),
        actorId: "doctor-1",
        herbSources: [],
        readMedicineType: async () => ({
          configured: true,
          medicineType: "TCM",
        }),
      }),
    ).rejects.toBeInstanceOf(KnowledgeClinicFormulaGuardError);
  });

  it("rejects newly published same-code identities inside the save transaction", async () => {
    const query = vi.fn(async (sql: string) => {
      if (String(sql).includes("clinic_medical_profile")) {
        return { rows: [{ medicine_type: "TCM" }] };
      }
      if (String(sql).includes("nedl_code = ANY")) {
        return {
          rows: [
            {
              id: "herb-1",
              release_id: "rel-herb",
              generic_name: "合成示范饮片",
              nedl_code: "HERB-001",
              version_label: "wp22-v1",
            },
            {
              id: "herb-2",
              release_id: "rel-herb-b",
              generic_name: "另一味合成饮片",
              nedl_code: "HERB-001",
              version_label: "other-v1",
            },
          ],
        };
      }
      return { rows: [] };
    });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });
    await expect(
      repository.saveClinicAuthoredFormula({
        release: {
          id: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          datasetId: "clinic.formula.CLINIC-COLD",
          sourceKind: "INTERNAL",
          title: "本诊所经验方",
          publisher: "本诊所",
          versionLabel: "clinic-authored-v1",
          licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
          sourceUrl: null,
          sourceRevision: null,
          contentSha256: "a".repeat(64),
          rowCount: 1,
          status: "STAGED",
          reviewStatus: "DRAFT",
          importedBy: "doctor-1",
          importedAt: "2026-09-18T00:00:00.000Z",
          isPatientRecord: false,
        },
        formula: {
          id: "formula-1",
          releaseId: "rel-formula",
          tenantId: "ten_a",
          clinicId: "cli_a",
          formulaCode: "CLINIC-COLD",
          formulaName: "本诊所感冒方",
          formulaPinyin: null,
          aliases: ["CLINIC-COLD"],
          sourceType: "CLINIC",
          sourceBook: null,
          sourceChapter: null,
          composition: [
            {
              herbCode: "HERB-001",
              role: "JUN",
              sourceReleaseId: "rel-herb",
              sourceRowId: "herb-1",
              sourceVersionLabel: "wp22-v1",
            },
          ],
          functions: null,
          indications: null,
          tcmPattern: null,
          copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
          reviewStatus: "DRAFT",
        },
        audit: {
          id: "audit-1",
          tenantId: "ten_a",
          clinicId: "cli_a",
          eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
          releaseId: "rel-formula",
          actorId: "doctor-1",
          actorRole: "DOCTOR",
          correlationId: "corr-1",
          datasetId: "clinic.formula.CLINIC-COLD",
          contentSha256: "a".repeat(64),
          rowCount: 1,
          failureCode: null,
          recordedAt: "2026-09-18T00:00:00.000Z",
        },
        payloadHash: "a".repeat(64),
        actorId: "doctor-1",
        herbSources: [
          {
            code: "HERB-001",
            displayName: "合成示范饮片",
            sourceReleaseId: "rel-herb",
            sourceRowId: "herb-1",
            sourceVersionLabel: "wp22-v1",
          },
        ],
        readMedicineType: async () => ({
          configured: true,
          medicineType: "TCM",
        }),
      }),
    ).rejects.toMatchObject({ code: "KNOWLEDGE_AMBIGUOUS_IDENTITY" });
  });
});

describeWithPostgres("Postgres clinic formula first-write interleave", () => {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL as string;
  const tenantId = "ten_aci0235r";
  const clinicId = "cli_aci0235r";
  const herbReleaseId = "aaaaaaaa-0235-4235-8235-aaaaaaaaaaaa";
  const herbRowId = "bbbbbbbb-0235-4235-8235-bbbbbbbbbbbb";
  const actorId = "doctor-1";

  const pool = new Pool({ connectionString: testDatabaseUrl });
  const database = new PostgresSqlDatabase(pool);
  const repository = new PostgresKnowledgeReferenceCatalogRepository(database);

  async function seedClinic(medicineType: "TCM" | "WESTERN") {
    await database.query(
      `INSERT INTO platform_tenant_registry (
           tenant_id, display_name, status, created_by, correlation_id
         ) VALUES ($1, $2, 'ACTIVE', $3, $4)
         ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, "ACI-0235 repair tenant", actorId, "aci-0235-seed"],
    );
    await database.query(
      `INSERT INTO platform_clinic_registry (
           tenant_id, clinic_id, display_name, status,
           provisioning_idempotency_hash, created_by, correlation_id
         ) VALUES ($1, $2, $3, 'ACTIVE', $4, $5, $6)
         ON CONFLICT (tenant_id, clinic_id) DO NOTHING`,
      [
        tenantId,
        clinicId,
        "ACI-0235 repair clinic",
        "c".repeat(64),
        actorId,
        "aci-0235-seed",
      ],
    );
    await database.query(
      `INSERT INTO clinic_medical_profile (
           tenant_id, clinic_id, medicine_type, version,
           last_idempotency_key, last_correlation_id, updated_by
         ) VALUES ($1, $2, $3, 1, $4, $5, $6)
         ON CONFLICT (tenant_id, clinic_id)
         DO UPDATE SET medicine_type = EXCLUDED.medicine_type, version = 1`,
      [
        tenantId,
        clinicId,
        medicineType,
        "aci-0235-profile",
        "aci-0235-profile",
        actorId,
      ],
    );
    await database.query(
      `DELETE FROM knowledge_tcm_formula WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_reference_drug WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_ingestion_audit WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_clinic_formula_write_intent WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_clinic_formula_operation_receipt WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `DELETE FROM knowledge_ingestion_release WHERE tenant_id = $1 AND clinic_id = $2`,
      [tenantId, clinicId],
    );
    await database.query(
      `INSERT INTO knowledge_ingestion_release (
           id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
           version_label, license_kind, content_sha256, row_count, status,
           review_status, imported_by
         ) VALUES ($1, $2, $3, $4, 'SYNTHETIC_TEST_ONLY', $5, $6, $7,
                   'SYNTHETIC_TEST_ONLY', $8, 1, 'ACTIVE', 'APPROVED', $9)`,
      [
        herbReleaseId,
        tenantId,
        clinicId,
        "tcm-herb-aci0235",
        "合成饮片",
        "synthetic",
        "wp22-v1",
        "d".repeat(64),
        actorId,
      ],
    );
    await database.query(
      `INSERT INTO knowledge_reference_drug (
           id, release_id, tenant_id, clinic_id, drug_type, generic_name,
           nedl_code, data_source, review_status
         ) VALUES ($1, $2, $3, $4, 'TCM_HERB', $5, $6, $7, 'APPROVED')`,
      [
        herbRowId,
        herbReleaseId,
        tenantId,
        clinicId,
        "合成示范饮片",
        "HERB-001",
        "TCM_DB_SYNTHETIC",
      ],
    );
  }

  function formulaInput(
    formulaCode: string,
    auditId: string,
    releaseId: string,
  ) {
    return {
      release: {
        id: releaseId,
        tenantId,
        clinicId,
        datasetId: `clinic.formula.${formulaCode}`,
        sourceKind: "INTERNAL" as const,
        title: "本诊所经验方",
        publisher: "本诊所",
        versionLabel: "clinic-authored-v1",
        licenseKind: "FIRST_PARTY_CLINIC_AUTHORED" as const,
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "a".repeat(64),
        rowCount: 1,
        status: "STAGED" as const,
        reviewStatus: "DRAFT" as const,
        importedBy: actorId,
        importedAt: "2026-09-18T00:00:00.000Z",
        isPatientRecord: false as const,
      },
      formula: {
        id: "ffffffff-0235-4235-8235-ffffffffffff",
        releaseId,
        tenantId,
        clinicId,
        formulaCode,
        formulaName: "本诊所感冒方",
        formulaPinyin: null,
        aliases: [formulaCode],
        sourceType: "CLINIC" as const,
        sourceBook: null,
        sourceChapter: null,
        composition: [
          {
            herbCode: "HERB-001",
            role: "JUN" as const,
            sourceReleaseId: herbReleaseId,
            sourceRowId: herbRowId,
            sourceVersionLabel: "wp22-v1",
          },
        ],
        functions: null,
        indications: null,
        tcmPattern: null,
        copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
        reviewStatus: "DRAFT" as const,
      },
      audit: {
        id: auditId,
        tenantId,
        clinicId,
        eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED" as const,
        releaseId,
        actorId,
        actorRole: "DOCTOR",
        correlationId: "aci-0235-interleave",
        datasetId: `clinic.formula.${formulaCode}`,
        contentSha256: "a".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
      payloadHash: "a".repeat(64),
      actorId,
      herbSources: [
        {
          code: "HERB-001",
          displayName: "合成示范饮片",
          sourceReleaseId: herbReleaseId,
          sourceRowId: herbRowId,
          sourceVersionLabel: "wp22-v1",
        },
      ],
      readMedicineType: async () => ({
        configured: true,
        medicineType: "TCM" as const,
      }),
    };
  }

  afterAll(async () => {
    await pool.end();
  });

  it("rejects a second-session western switch committed before save", async () => {
    await seedClinic("TCM");
    const writer = new Pool({ connectionString: testDatabaseUrl });
    try {
      await writer.query(
        `UPDATE clinic_medical_profile
              SET medicine_type = 'WESTERN'
            WHERE tenant_id = $1 AND clinic_id = $2`,
        [tenantId, clinicId],
      );
    } finally {
      await writer.end();
    }
    await expect(
      repository.saveClinicAuthoredFormula(
        formulaInput(
          "CLINIC-SWITCH",
          "30303030-0235-4235-8235-303030303030",
          "31313131-0235-4235-8235-313131313131",
        ),
      ),
    ).rejects.toBeInstanceOf(KnowledgeClinicFormulaGuardError);
  });

  it("rejects a second-session herb revoke committed before save", async () => {
    await seedClinic("TCM");
    const writer = new Pool({ connectionString: testDatabaseUrl });
    try {
      await writer.query(
        `UPDATE knowledge_ingestion_release
              SET status = 'REVOKED'
            WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
        [tenantId, clinicId, herbReleaseId],
      );
    } finally {
      await writer.end();
    }
    await expect(
      repository.saveClinicAuthoredFormula(
        formulaInput(
          "CLINIC-REVOKE",
          "32323232-0235-4235-8235-323232323232",
          "33333333-0235-4235-8235-333333333333",
        ),
      ),
    ).rejects.toBeInstanceOf(KnowledgeClinicFormulaGuardError);
  });

  it("holds FOR UPDATE so a second session cannot switch type mid-save", async () => {
    await seedClinic("TCM");
    const locker = await pool.connect();
    const writer = await pool.connect();
    try {
      await locker.query("BEGIN");
      await locker.query(
        `SELECT medicine_type FROM clinic_medical_profile
            WHERE tenant_id = $1 AND clinic_id = $2
            FOR UPDATE`,
        [tenantId, clinicId],
      );
      await writer.query("SET lock_timeout = '200ms'");
      await expect(
        writer.query(
          `UPDATE clinic_medical_profile
                SET medicine_type = 'WESTERN'
              WHERE tenant_id = $1 AND clinic_id = $2`,
          [tenantId, clinicId],
        ),
      ).rejects.toThrow();
    } finally {
      await locker.query("ROLLBACK").catch(() => undefined);
      locker.release();
      writer.release();
    }
  });

  it("rejects overlapping saveClinicAuthoredFormula after a second session publishes a same-code herb", async () => {
    await seedClinic("TCM");
    const locker = await pool.connect();
    try {
      await locker.query("BEGIN");
      await locker.query(
        `INSERT INTO knowledge_clinic_catalog_lock (tenant_id, clinic_id)
         VALUES ($1, $2)
         ON CONFLICT (tenant_id, clinic_id) DO NOTHING`,
        [tenantId, clinicId],
      );
      await locker.query(
        `SELECT tenant_id FROM knowledge_clinic_catalog_lock
          WHERE tenant_id = $1 AND clinic_id = $2
          FOR UPDATE`,
        [tenantId, clinicId],
      );
      const savePromise = repository.saveClinicAuthoredFormula(
        formulaInput(
          "CLINIC-OVERLAP",
          "34343434-0235-4235-8235-343434343434",
          "35353535-0235-4235-8235-353535353535",
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
      await locker.query(
        `INSERT INTO knowledge_ingestion_release (
             id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
             version_label, license_kind, content_sha256, row_count, status,
             review_status, imported_by
           ) VALUES ($1, $2, $3, $4, 'SYNTHETIC_TEST_ONLY', $5, $6, $7,
                     'SYNTHETIC_TEST_ONLY', $8, 1, 'ACTIVE', 'APPROVED', $9)`,
        [
          "cccccccc-0235-4235-8235-cccccccccccc",
          tenantId,
          clinicId,
          "tcm-herb-aci0235-b",
          "另一合成饮片",
          "synthetic",
          "other-v1",
          "e".repeat(64),
          actorId,
        ],
      );
      await locker.query(
        `INSERT INTO knowledge_reference_drug (
             id, release_id, tenant_id, clinic_id, drug_type, generic_name,
             nedl_code, data_source, review_status
           ) VALUES ($1, $2, $3, $4, 'TCM_HERB', $5, $6, $7, 'APPROVED')`,
        [
          "dddddddd-0235-4235-8235-dddddddddddd",
          "cccccccc-0235-4235-8235-cccccccccccc",
          tenantId,
          clinicId,
          "另一味合成饮片",
          "HERB-001",
          "TCM_DB_SYNTHETIC",
        ],
      );
      await locker.query("COMMIT");
      await expect(savePromise).rejects.toMatchObject({
        code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
      });
    } finally {
      await locker.query("ROLLBACK").catch(() => undefined);
      locker.release();
    }
  });
});
