import { describe, expect, it, vi } from "vitest";
import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  KnowledgeWriteOutcomeUnknownError,
} from "../domain/knowledge-western-ingestion.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import {
  PostgresKnowledgeReferenceCatalogRepository,
  insertKnowledgeAuditSql,
  insertKnowledgeDrugSql,
  insertKnowledgeReleaseSql,
  listKnowledgeDrugsSql,
  listKnowledgeReleaseContentSql,
} from "./knowledge-reference-catalog-repository.js";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";

const release = {
  id: "rel-1",
  tenantId: "ten_a",
  clinicId: "cli_a",
  datasetId: "nedl-2026-synthetic",
  sourceKind: "SYNTHETIC_TEST_ONLY",
  title: "合成基本药物目录夹具",
  publisher: "AI Clinic OS synthetic NEDL fixture",
  versionLabel: "wp21-v1",
  licenseKind: "SYNTHETIC_TEST_ONLY" as const,
  sourceUrl: null,
  sourceRevision: null,
  contentSha256: "a".repeat(64),
  rowCount: 2,
  status: "STAGED" as const,
  reviewStatus: "DRAFT" as const,
  importedBy: "importer@host",
  importedAt: "2026-09-17T00:00:00.000Z",
  isPatientRecord: false as const,
};

const drugs = [
  {
    id: "drug-1",
    releaseId: "rel-1",
    tenantId: "ten_a",
    clinicId: "cli_a",
    drugType: "WESTERN" as const,
    genericName: "合成示范西药",
    pinyin: null,
    aliases: null,
    approvalNumber: null,
    atcCode: null,
    nedlCode: "SYN-001",
    dosageForm: "片剂",
    strength: "0.25g",
    manufacturer: null,
    dataSource: "NEDL_SYNTHETIC" as const,
    reviewStatus: "DRAFT" as const,
    isPatientRecord: false as const,
  },
  {
    id: "drug-2",
    releaseId: "rel-1",
    tenantId: "ten_a",
    clinicId: "cli_a",
    drugType: "TCM_PATENT" as const,
    genericName: "合成示范中成药",
    pinyin: null,
    aliases: null,
    approvalNumber: null,
    atcCode: null,
    nedlCode: "SYN-002",
    dosageForm: "颗粒剂",
    strength: null,
    manufacturer: null,
    dataSource: "NEDL_SYNTHETIC" as const,
    reviewStatus: "DRAFT" as const,
    isPatientRecord: false as const,
  },
];

const successAudit = {
  id: "aud-1",
  tenantId: "ten_a",
  clinicId: "cli_a",
  eventType: "KNOWLEDGE_RELEASE_IMPORTED" as const,
  releaseId: "rel-1",
  actorId: "importer@host",
  actorRole: "PLATFORM_ADMIN",
  correlationId: "corr-wp21",
  datasetId: "nedl-2026-synthetic",
  contentSha256: "a".repeat(64),
  rowCount: 2,
  failureCode: null,
  recordedAt: "2026-09-17T00:00:00.000Z",
};

interface CatalogStore {
  releases: Array<Record<string, unknown>>;
  drugs: Array<Record<string, unknown>>;
  audits: Array<Record<string, unknown>>;
}

function cloneStore(store: CatalogStore): CatalogStore {
  return JSON.parse(JSON.stringify(store)) as CatalogStore;
}

function createFakeKnowledgeDatabase(
  options: {
    failOnDrugIndex?: number;
    failOnSuccessAudit?: boolean;
  } = {},
): TransactionalSqlExecutor & { store: CatalogStore } {
  const store: CatalogStore = { releases: [], drugs: [], audits: [] };
  let queue = Promise.resolve();

  const execute = async (
    working: CatalogStore,
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: unknown[] }> => {
    if (text === insertKnowledgeReleaseSql) {
      const duplicateId = working.releases.some((row) => row.id === values[0]);
      if (duplicateId) {
        const error = new Error("duplicate release id");
        (error as { code?: string; constraint?: string }).code = "23505";
        (error as { constraint?: string }).constraint =
          "knowledge_ingestion_release_pkey";
        throw error;
      }
      const duplicate = working.releases.some(
        (row) =>
          row.tenant_id === values[1] &&
          row.clinic_id === values[2] &&
          row.content_sha256 === values[11],
      );
      if (duplicate) {
        const error = new Error("duplicate content hash");
        (error as { code?: string; constraint?: string }).code = "23505";
        (error as { constraint?: string }).constraint =
          "knowledge_ingestion_release_sha_unique";
        throw error;
      }
      working.releases.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        content_sha256: values[11],
        status: values[13],
        review_status: values[14],
      });
      return { rows: [] };
    }
    if (text === insertKnowledgeDrugSql) {
      if (working.drugs.some((row) => row.id === values[0])) {
        const error = new Error("duplicate drug id");
        (error as { code?: string; constraint?: string }).code = "23505";
        (error as { constraint?: string }).constraint =
          "knowledge_reference_drug_pkey";
        throw error;
      }
      const nextIndex = working.drugs.length;
      if (
        options.failOnDrugIndex !== undefined &&
        nextIndex === options.failOnDrugIndex
      ) {
        throw new KnowledgeImportPersistError("synthetic mid-drug failure");
      }
      working.drugs.push({
        id: values[0],
        release_id: values[1],
        tenant_id: values[2],
        clinic_id: values[3],
        drug_type: values[4],
        generic_name: values[5],
        review_status: values[15],
      });
      return { rows: [] };
    }
    if (text === insertKnowledgeAuditSql) {
      if (working.audits.some((row) => row.id === values[0])) {
        const error = new Error("duplicate audit id");
        (error as { code?: string; constraint?: string }).code = "23505";
        (error as { constraint?: string }).constraint =
          "knowledge_ingestion_audit_pkey";
        throw error;
      }
      if (
        options.failOnSuccessAudit &&
        values[3] === "KNOWLEDGE_RELEASE_IMPORTED"
      ) {
        throw new KnowledgeImportPersistError(
          "synthetic success-audit failure",
        );
      }
      working.audits.push({
        id: values[0],
        tenant_id: values[1],
        clinic_id: values[2],
        event_type: values[3],
        release_id: values[4],
        failure_code: values[11],
        recorded_at: "2026-09-17T00:00:00.000Z",
      });
      return { rows: [] };
    }
    if (text === listKnowledgeReleaseContentSql) {
      return {
        rows: working.releases
          .filter(
            (row) => row.tenant_id === values[0] && row.clinic_id === values[1],
          )
          .map((row) => ({
            tenant_id: row.tenant_id,
            clinic_id: row.clinic_id,
            content_sha256: row.content_sha256,
          })),
      };
    }
    if (text === listKnowledgeDrugsSql) {
      return {
        rows: working.drugs.filter(
          (row) =>
            row.tenant_id === values[0] &&
            row.clinic_id === values[1] &&
            row.release_id === values[2],
        ),
      };
    }
    return { rows: [] };
  };

  const database: TransactionalSqlExecutor & { store: CatalogStore } = {
    store,
    query: (text, values) => execute(store, text, values),
    transaction: (work) => {
      const run = queue.then(async () => {
        const pending = cloneStore(store);
        try {
          const result = await work({
            query: (text, values) => execute(pending, text, values),
          });
          store.releases = pending.releases;
          store.drugs = pending.drugs;
          store.audits = pending.audits;
          return result;
        } catch (error) {
          throw error;
        }
      });
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return database;
}

describe("PostgresKnowledgeReferenceCatalogRepository", () => {
  it("scopes release, drug, and audit SQL by tenant and clinic", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });

    await repository.listReleaseContent({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    await repository.listDrugs({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: "rel-1",
    });
    await repository.saveStagedRelease({
      release,
      drugs: [drugs[0]!],
      audit: { ...successAudit, rowCount: 1 },
    });

    expect(query.mock.calls[0]?.[0]).toBe(listKnowledgeReleaseContentSql);
    expect(query.mock.calls[0]?.[1]).toEqual(["ten_a", "cli_a"]);
    expect(query.mock.calls[1]?.[0]).toBe(listKnowledgeDrugsSql);
    expect(query.mock.calls[1]?.[1]).toEqual(["ten_a", "cli_a", "rel-1"]);
    expect(String(query.mock.calls[2]?.[0])).toContain(
      "knowledge_clinic_catalog_lock",
    );
    expect(query.mock.calls[2]?.[1]).toEqual(["ten_a", "cli_a"]);
    expect(String(query.mock.calls[3]?.[0])).toContain(
      "knowledge_clinic_catalog_lock",
    );
    expect(query.mock.calls[4]?.[0]).toBe(insertKnowledgeReleaseSql);
    expect(query.mock.calls[4]?.[1]?.slice(0, 3)).toEqual([
      "rel-1",
      "ten_a",
      "cli_a",
    ]);
    expect(query.mock.calls[4]?.[1]).toContain("STAGED");
    expect(query.mock.calls[4]?.[1]).toContain("DRAFT");
    expect(query.mock.calls[5]?.[0]).toBe(insertKnowledgeDrugSql);
    expect(query.mock.calls[5]?.[1]?.slice(2, 5)).toEqual([
      "ten_a",
      "cli_a",
      "WESTERN",
    ]);
    expect(query.mock.calls[6]?.[0]).toBe(insertKnowledgeAuditSql);
    expect(insertKnowledgeReleaseSql).toContain("tenant_id");
    expect(insertKnowledgeReleaseSql).toContain("clinic_id");
  });

  it("rolls back release and drugs when a later drug insert fails", async () => {
    const database = createFakeKnowledgeDatabase({ failOnDrugIndex: 1 });
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );

    await expect(
      repository.saveStagedRelease({ release, drugs, audit: successAudit }),
    ).rejects.toBeInstanceOf(KnowledgeImportPersistError);

    expect(database.store.releases).toEqual([]);
    expect(database.store.drugs).toEqual([]);
    expect(database.store.audits).toEqual([]);
  });

  it("rolls back the batch when the success audit cannot be written", async () => {
    const database = createFakeKnowledgeDatabase({ failOnSuccessAudit: true });
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );

    await expect(
      repository.saveStagedRelease({ release, drugs, audit: successAudit }),
    ).rejects.toBeInstanceOf(KnowledgeImportPersistError);

    expect(database.store.releases).toEqual([]);
    expect(database.store.drugs).toEqual([]);
    expect(database.store.audits).toEqual([]);
  });

  it("lets the unique content-hash constraint decide duplicate and concurrent saves", async () => {
    const database = createFakeKnowledgeDatabase();
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );

    await repository.saveStagedRelease({ release, drugs, audit: successAudit });
    await expect(
      repository.saveStagedRelease({
        release: { ...release, id: "rel-2" },
        drugs: drugs.map((drug) => ({
          ...drug,
          id: `${drug.id}-b`,
          releaseId: "rel-2",
        })),
        audit: { ...successAudit, id: "aud-2", releaseId: "rel-2" },
      }),
    ).rejects.toBeInstanceOf(KnowledgeContentHashConflictError);

    const [first, second] = await Promise.allSettled([
      repository.saveStagedRelease({
        release: { ...release, id: "rel-3", contentSha256: "b".repeat(64) },
        drugs: drugs.map((drug) => ({
          ...drug,
          id: `${drug.id}-c`,
          releaseId: "rel-3",
        })),
        audit: {
          ...successAudit,
          id: "aud-3",
          releaseId: "rel-3",
          contentSha256: "b".repeat(64),
        },
      }),
      repository.saveStagedRelease({
        release: { ...release, id: "rel-4", contentSha256: "b".repeat(64) },
        drugs: drugs.map((drug) => ({
          ...drug,
          id: `${drug.id}-d`,
          releaseId: "rel-4",
        })),
        audit: {
          ...successAudit,
          id: "aud-4",
          releaseId: "rel-4",
          contentSha256: "b".repeat(64),
        },
      }),
    ]);

    const fulfilled = [first, second].filter(
      (result) => result.status === "fulfilled",
    );
    const rejected = [first, second].filter(
      (result) => result.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      KnowledgeContentHashConflictError,
    );
    expect(database.store.releases).toHaveLength(2);
    expect(database.store.drugs).toHaveLength(4);
    expect(
      database.store.audits.every(
        (audit) => audit.event_type === "KNOWLEDGE_RELEASE_IMPORTED",
      ),
    ).toBe(true);
  });

  it("maps primary-key unique violations separately from content-hash conflicts", async () => {
    const database = createFakeKnowledgeDatabase();
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );
    await repository.saveStagedRelease({ release, drugs, audit: successAudit });

    await expect(
      repository.saveStagedRelease({
        release: { ...release, contentSha256: "c".repeat(64) },
        drugs: drugs.map((drug) => ({
          ...drug,
          id: `${drug.id}-e`,
        })),
        audit: { ...successAudit, id: "aud-pk", contentSha256: "c".repeat(64) },
      }),
    ).rejects.toBeInstanceOf(KnowledgeIdentityConflictError);

    await expect(
      repository.saveStagedRelease({
        release: { ...release, id: "rel-hash" },
        drugs: drugs.map((drug) => ({
          ...drug,
          id: `${drug.id}-f`,
          releaseId: "rel-hash",
        })),
        audit: {
          ...successAudit,
          id: "aud-hash",
          releaseId: "rel-hash",
        },
      }),
    ).rejects.toBeInstanceOf(KnowledgeContentHashConflictError);

    expect(database.store.releases).toHaveLength(1);
    expect(database.store.drugs).toHaveLength(2);
  });

  it("maps COMMIT-ack loss on review writes to KnowledgeWriteOutcomeUnknownError", async () => {
    const database: TransactionalSqlExecutor = {
      query: async () => ({ rows: [] }),
      transaction: async () => {
        throw new SqlTransactionCommitUnknownError(new Error("ack lost"));
      },
    };
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      database,
    );
    await expect(
      repository.saveReviewedRelease({
        release: {
          ...release,
          reviewStatus: "APPROVED",
          reviewedBy: "doctor-1",
          reviewedAt: "2026-09-17T12:00:00.000Z",
        },
        audit: {
          ...successAudit,
          eventType: "KNOWLEDGE_RELEASE_APPROVED",
        },
      }),
    ).rejects.toBeInstanceOf(KnowledgeWriteOutcomeUnknownError);
  });

  it("filters identity-row SQL by APPROVED review_status across catalog tables", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresKnowledgeReferenceCatalogRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });
    await repository.listIdentityRows({
      tenantId: "ten_a",
      clinicId: "cli_a",
      releaseId: "rel-1",
      reviewStatus: "APPROVED",
    });
    const sql = query.mock.calls.map((call) => String(call[0]));
    expect(sql).toHaveLength(5);
    expect(
      sql.every(
        (statement) =>
          statement.includes("review_status") &&
          (statement.includes("AND review_status = $4") ||
            statement.includes("AND d.review_status = $4")),
      ),
    ).toBe(true);
    expect(
      query.mock.calls.every(
        (call) =>
          JSON.stringify(call[1]) ===
          JSON.stringify(["ten_a", "cli_a", "rel-1", "APPROVED"]),
      ),
    ).toBe(true);
  });

  it("saves and queries drug instructions correctly in Postgres repository", async () => {
    const query = vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes("FROM knowledge_ingestion_release"))
        return {
          rows: [
            {
              id: "rel-1",
              tenant_id: "ten_a",
              clinic_id: "cli_a",
              dataset_id: "test",
              source_kind: "SYNTHETIC_TEST_ONLY",
              title: "TEST",
              publisher: "TEST",
              version_label: "test",
              license_kind: "SYNTHETIC_TEST_ONLY",
              content_sha256: "a".repeat(64),
              row_count: 1,
              status: sql.includes("FOR UPDATE") ? "STAGED" : "ACTIVE",
              review_status: sql.includes("FOR UPDATE") ? "DRAFT" : "APPROVED",
              imported_by: "importer",
              imported_at: "2026-09-17T00:00:00Z",
              reviewed_by: "doctor",
              reviewed_at: "2026-09-18T00:00:00Z",
            },
          ],
        };
      if (sql.includes("INSERT INTO knowledge_reference_drug_instruction"))
        return { rows: [{ id: "inst-1" }] };
      if (
        sql.includes("knowledge_reference_drug_instruction") &&
        sql.includes("JOIN knowledge_ingestion_release")
      ) {
        return {
          rows: [
            {
              id: "inst-1",
              release_id: "rel-1",
              tenant_id: "ten_a",
              clinic_id: "cli_a",
              drug_code: "SYN-001",
              generic_name: "阿莫西林胶囊",
              approval_number: "国药准字H12345678",
              dosage_form: "胶囊剂",
              strength: "0.25g",
              indications: JSON.stringify([
                { text: "扁桃体炎", icd10Code: "J03" },
              ]),
              contraindications: JSON.stringify([{ text: "青霉素过敏禁用" }]),
              adult_dosage: JSON.stringify({
                doseAmount: "500",
                doseUnit: "mg",
                route: "oral",
                frequency: "tid",
              }),
              pediatric_dosage: null,
              precautions: JSON.stringify(["皮试"]),
              interactions: JSON.stringify([]),
              adverse_reactions: JSON.stringify([]),
              source_name: "药监局规范",
              source_url: null,
              version_label: "2024V1",
              published_date: "2024-01-01",
              review_status: "APPROVED",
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

    await repository.saveDrugInstructions({
      releaseId: "rel-1",
      tenantId: "ten_a",
      clinicId: "cli_a",
      instructions: [
        {
          id: "inst-1",
          releaseId: "rel-1",
          tenantId: "ten_a",
          clinicId: "cli_a",
          drugCode: "SYN-001",
          genericName: "阿莫西林胶囊",
          indications: [{ text: "扁桃体炎", icd10Code: "J03" }],
          contraindications: [{ text: "青霉素过敏禁用" }],
          adultDosage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
          },
          sourceName: "药监局规范",
          versionLabel: "2024V1",
          reviewStatus: "DRAFT",
        },
      ],
    });

    expect(query).toHaveBeenCalled();
    const insertCall = query.mock.calls.find((c) =>
      String(c[0]).includes("INSERT INTO knowledge_reference_drug_instruction"),
    );
    expect(insertCall).toBeDefined();

    const active = await repository.findActiveDrugInstruction({
      tenantId: "ten_a",
      clinicId: "cli_a",
      drugCode: "SYN-001",
    });
    expect(active?.drugCode).toBe("SYN-001");
    expect(active?.adultDosage.doseAmount).toBe("500");
    expect(active?.indications).toEqual([
      { text: "扁桃体炎", icd10Code: "J03" },
    ]);
  });

  it("handles drug instructions lifecycle correctly in InMemory repository", async () => {
    const memoryRepo = new InMemoryKnowledgeReferenceCatalogRepository();
    // 1. Initial stage: release is STAGED and DRAFT
    await memoryRepo.saveStagedRelease({
      release: {
        id: "rel-inst-1",
        tenantId: "ten_test",
        clinicId: "cli_test",
        datasetId: "ds-instructions",
        sourceKind: "SYNTHETIC_TEST_ONLY",
        title: "说明书测试集",
        publisher: "测试",
        versionLabel: "2026-v1",
        licenseKind: "SYNTHETIC_TEST_ONLY",
        sourceUrl: null,
        sourceRevision: null,
        contentSha256: "b".repeat(64),
        rowCount: 1,
        status: "STAGED",
        reviewStatus: "DRAFT",
        importedBy: "importer",
        importedAt: "2026-09-18T00:00:00.000Z",
        isPatientRecord: false,
      },
      audit: {
        id: "aud-inst-1",
        tenantId: "ten_test",
        clinicId: "cli_test",
        eventType: "KNOWLEDGE_RELEASE_IMPORTED",
        releaseId: "rel-inst-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-1",
        datasetId: "ds-instructions",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T00:00:00.000Z",
      },
    });

    await memoryRepo.saveDrugInstructions({
      releaseId: "rel-inst-1",
      tenantId: "ten_test",
      clinicId: "cli_test",
      instructions: [
        {
          id: "inst-test-1",
          releaseId: "rel-inst-1",
          tenantId: "ten_test",
          clinicId: "cli_test",
          drugCode: "W-AMOX",
          genericName: "阿莫西林胶囊",
          indications: [{ text: "中耳炎", icd10Code: "H66" }],
          contraindications: [{ text: "青霉素过敏" }],
          adultDosage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
          },
          sourceName: "官方说明书范本",
          versionLabel: "2024V1",
          reviewStatus: "DRAFT",
        },
      ],
    });

    // Not visible because release is STAGED/DRAFT and instruction is DRAFT
    let active = await memoryRepo.findActiveDrugInstruction({
      tenantId: "ten_test",
      clinicId: "cli_test",
      drugCode: "W-AMOX",
    });
    expect(active).toBeNull();

    // Doctor reviews instruction to APPROVED
    const reviewed = await memoryRepo.reviewDrugInstruction({
      instructionId: "inst-test-1",
      releaseId: "rel-inst-1",
      tenantId: "ten_test",
      clinicId: "cli_test",
      reviewStatus: "APPROVED",
      audit: {
        id: "aud-inst-appr",
        tenantId: "ten_test",
        clinicId: "cli_test",
        eventType: "KNOWLEDGE_RELEASE_APPROVED",
        releaseId: "rel-inst-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-inst-rev",
        datasetId: "ds-instructions",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T01:00:00.000Z",
      },
    });
    expect(reviewed.reviewStatus).toBe("APPROVED");

    // Still not active because release is not ACTIVE + APPROVED
    active = await memoryRepo.findActiveDrugInstruction({
      tenantId: "ten_test",
      clinicId: "cli_test",
      drugCode: "W-AMOX",
    });
    expect(active).toBeNull();

    // Now review release and publish release
    await memoryRepo.saveReviewedRelease({
      release: {
        ...(await memoryRepo.getRelease({
          tenantId: "ten_test",
          clinicId: "cli_test",
          releaseId: "rel-inst-1",
        }))!,
        reviewStatus: "APPROVED",
        reviewedBy: "doctor-1",
        reviewedAt: "2026-09-18T01:00:00.000Z",
      },
      audit: {
        id: "aud-inst-rev",
        tenantId: "ten_test",
        clinicId: "cli_test",
        eventType: "KNOWLEDGE_RELEASE_APPROVED",
        releaseId: "rel-inst-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-2",
        datasetId: "ds-instructions",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T01:00:00.000Z",
      },
    });

    await memoryRepo.savePublishedRelease({
      release: {
        ...(await memoryRepo.getRelease({
          tenantId: "ten_test",
          clinicId: "cli_test",
          releaseId: "rel-inst-1",
        }))!,
        status: "ACTIVE",
      },
      audit: {
        id: "aud-inst-pub",
        tenantId: "ten_test",
        clinicId: "cli_test",
        eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
        releaseId: "rel-inst-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "corr-3",
        datasetId: "ds-instructions",
        contentSha256: "b".repeat(64),
        rowCount: 1,
        failureCode: null,
        recordedAt: "2026-09-18T02:00:00.000Z",
      },
    });

    // Now it MUST be found and active!
    active = await memoryRepo.findActiveDrugInstruction({
      tenantId: "ten_test",
      clinicId: "cli_test",
      drugCode: "W-AMOX",
    });
    expect(active).not.toBeNull();
    expect(active?.drugCode).toBe("W-AMOX");
    expect(active?.indications).toEqual([{ text: "中耳炎", icd10Code: "H66" }]);
  });
});
