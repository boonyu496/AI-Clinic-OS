import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeWriteOutcomeUnknownError,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeReferenceDrugRecord,
  type KnowledgeReferenceReleaseRecord,
} from "../domain/knowledge-western-ingestion.js";
import type {
  KnowledgeAcupointRecord,
  KnowledgeClassicTextRecord,
  KnowledgeHerbRecord,
  KnowledgeTcmDiagnosisCodeRecord,
  KnowledgeTcmFormulaRecord,
} from "../domain/knowledge-tcm-ingestion.js";
import type {
  KnowledgeReviewIdentityRow,
  KnowledgeReviewReleaseRecord,
  KnowledgeReviewStatus,
} from "../domain/knowledge-review.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

export const insertKnowledgeReleaseSql = `
INSERT INTO knowledge_ingestion_release (
  id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
  version_label, license_kind, source_url, source_revision, content_sha256,
  row_count, status, review_status, imported_by, imported_at
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
)`.trim();

export const insertKnowledgeDrugSql = `
INSERT INTO knowledge_reference_drug (
  id, release_id, tenant_id, clinic_id, drug_type, generic_name, pinyin,
  aliases, approval_number, atc_code, nedl_code, dosage_form, strength,
  manufacturer, tcm_category, tcm_nature, tcm_flavor, tcm_meridians,
  tcm_toxicity, data_source, review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15,
  $16, $17::jsonb, $18::jsonb, $19, $20, $21
)`.trim();

export const insertKnowledgeFormulaSql = `
INSERT INTO knowledge_tcm_formula (
  id, release_id, tenant_id, clinic_id, formula_name, formula_pinyin, aliases,
  source_type, source_book, source_chapter, composition, functions,
  indications, tcm_pattern, copyright_status, review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11::jsonb, $12, $13, $14,
  $15, $16
)`.trim();

export const insertKnowledgeClassicTextSql = `
INSERT INTO knowledge_classic_text (
  id, release_id, tenant_id, clinic_id, book_title, book_author, book_dynasty,
  chapter_title, chapter_number, content_layer, original_text, related_diseases,
  related_patterns, related_formulas, related_herbs, copyright_status,
  review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb,
  $14::jsonb, $15::jsonb, $16, $17
)`.trim();

export const insertKnowledgeDiagnosisSql = `
INSERT INTO knowledge_tcm_diagnosis_code (
  id, release_id, tenant_id, clinic_id, code_system, code, display, code_type,
  parent_code, category_level, icd10_mappings, review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12
)`.trim();

export const insertKnowledgeAcupointSql = `
INSERT INTO knowledge_acupoint (
  id, release_id, tenant_id, clinic_id, code, chinese_name, pinyin,
  meridian_code, meridian_name, location, indications, contraindications,
  review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13
)`.trim();

export const insertKnowledgeAuditSql = `
INSERT INTO knowledge_ingestion_audit (
  id, tenant_id, clinic_id, event_type, release_id, actor_id, actor_role,
  correlation_id, dataset_id, content_sha256, row_count, failure_code
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
)`.trim();

export const listKnowledgeReleaseContentSql = `
SELECT tenant_id, clinic_id, content_sha256
  FROM knowledge_ingestion_release
 WHERE tenant_id = $1 AND clinic_id = $2`.trim();

export const listKnowledgeDrugsSql = `
SELECT id, release_id, tenant_id, clinic_id, drug_type, generic_name, pinyin,
       aliases, approval_number, atc_code, nedl_code, dosage_form, strength,
       manufacturer, data_source, review_status
  FROM knowledge_reference_drug
 WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3`.trim();

export const listKnowledgeReleasesSql = `
SELECT id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
       version_label, license_kind, content_sha256, row_count, status,
       review_status, imported_by, imported_at, reviewed_by, reviewed_at
  FROM knowledge_ingestion_release
 WHERE tenant_id = $1 AND clinic_id = $2`.trim();

export const getKnowledgeReleaseSql = `
SELECT id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
       version_label, license_kind, content_sha256, row_count, status,
       review_status, imported_by, imported_at, reviewed_by, reviewed_at
  FROM knowledge_ingestion_release
 WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`.trim();

export const listKnowledgeActiveDatasetsSql = `
SELECT tenant_id, clinic_id, dataset_id, status
  FROM knowledge_ingestion_release
 WHERE tenant_id = $1 AND clinic_id = $2 AND status = 'ACTIVE'`.trim();

export const updateKnowledgeReleaseReviewSql = `
UPDATE knowledge_ingestion_release
   SET review_status = $1, reviewed_by = $2, reviewed_at = $3
 WHERE id = $4 AND tenant_id = $5 AND clinic_id = $6
   AND status = 'STAGED' AND review_status = 'DRAFT'
 RETURNING id`.trim();

export const updateKnowledgeReleasePublishSql = `
UPDATE knowledge_ingestion_release
   SET status = 'ACTIVE'
 WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
   AND status = 'STAGED' AND review_status = 'APPROVED'
 RETURNING id`.trim();

export const updateKnowledgeChildReviewSql = [
  `UPDATE knowledge_reference_drug SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_tcm_formula SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_classic_text SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_tcm_diagnosis_code SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_acupoint SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
] as const;

export const listKnowledgeAuditsSql = `
SELECT id, tenant_id, clinic_id, event_type, release_id, actor_id, actor_role,
       correlation_id, dataset_id, content_sha256, row_count, failure_code,
       recorded_at
  FROM knowledge_ingestion_audit
 WHERE tenant_id = $1 AND clinic_id = $2`.trim();

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

function uniqueViolationConstraint(error: unknown): string | undefined {
  if (!isUniqueViolation(error)) {
    return undefined;
  }
  const constraint = (error as { constraint?: string }).constraint;
  return typeof constraint === "string" ? constraint : undefined;
}

function isCommitOutcomeUnknown(error: unknown): boolean {
  return (
    error instanceof SqlTransactionCommitUnknownError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "SQL_COMMIT_OUTCOME_UNKNOWN")
  );
}

async function runKnowledgeWriteTransaction<T>(
  sql: TransactionalSqlExecutor,
  work: (transaction: SqlExecutor) => Promise<T>,
): Promise<T> {
  try {
    return await sql.transaction(work);
  } catch (error) {
    if (isCommitOutcomeUnknown(error)) {
      throw new KnowledgeWriteOutcomeUnknownError();
    }
    throw error;
  }
}

function mapUniqueViolation(error: unknown): Error {
  if (
    uniqueViolationConstraint(error) ===
    "knowledge_ingestion_release_sha_unique"
  ) {
    return new KnowledgeContentHashConflictError();
  }
  const constraint = uniqueViolationConstraint(error);
  return new KnowledgeIdentityConflictError(
    constraint
      ? `唯一约束冲突: ${constraint}`
      : "发布批次、药品或审计标识必须唯一。",
  );
}

interface ReleaseRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  dataset_id: string;
  source_kind: string;
  title: string;
  publisher: string;
  version_label: string;
  license_kind: string;
  content_sha256: string;
  row_count: number;
  status: KnowledgeReviewReleaseRecord["status"];
  review_status: KnowledgeReviewReleaseRecord["reviewStatus"];
  imported_by: string;
  imported_at: Date | string;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
}

function iso(value: Date | string | null): string | null {
  if (value == null) return null;
  return typeof value === "string" ? value : value.toISOString();
}

function mapReleaseRow(row: ReleaseRow): KnowledgeReviewReleaseRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    datasetId: row.dataset_id,
    sourceKind: row.source_kind,
    title: row.title,
    publisher: row.publisher,
    versionLabel: row.version_label,
    licenseKind: row.license_kind,
    contentSha256: row.content_sha256,
    rowCount: row.row_count,
    status: row.status,
    reviewStatus: row.review_status,
    importedBy: row.imported_by,
    importedAt: iso(row.imported_at) ?? "",
    reviewedBy: row.reviewed_by,
    reviewedAt: iso(row.reviewed_at),
    isPatientRecord: false,
  };
}

export function identityListQuery(scope: {
  tenantId: string;
  clinicId: string;
  releaseId: string;
  reviewStatus?: KnowledgeReviewStatus;
}): { filter: string; params: string[] } {
  const params = [scope.tenantId, scope.clinicId, scope.releaseId];
  if (!scope.reviewStatus) {
    return { filter: "", params };
  }
  params.push(scope.reviewStatus);
  return { filter: " AND review_status = $4", params };
}

async function insertRelease(
  sql: SqlExecutor,
  release: KnowledgeReferenceReleaseRecord,
): Promise<void> {
  await sql.query(insertKnowledgeReleaseSql, [
    release.id,
    release.tenantId,
    release.clinicId,
    release.datasetId,
    release.sourceKind,
    release.title,
    release.publisher,
    release.versionLabel,
    release.licenseKind,
    release.sourceUrl,
    release.sourceRevision,
    release.contentSha256,
    release.rowCount,
    release.status,
    release.reviewStatus,
    release.importedBy,
    release.importedAt,
  ]);
}

async function insertDrug(
  sql: SqlExecutor,
  drug: KnowledgeReferenceDrugRecord,
): Promise<void> {
  await sql.query(insertKnowledgeDrugSql, [
    drug.id,
    drug.releaseId,
    drug.tenantId,
    drug.clinicId,
    drug.drugType,
    drug.genericName,
    drug.pinyin,
    drug.aliases ? JSON.stringify(drug.aliases) : null,
    drug.approvalNumber,
    drug.atcCode,
    drug.nedlCode,
    drug.dosageForm,
    drug.strength,
    drug.manufacturer,
    null,
    null,
    null,
    null,
    null,
    drug.dataSource,
    drug.reviewStatus,
  ]);
}

async function insertAudit(
  sql: SqlExecutor,
  audit: KnowledgeIngestionAuditRecord,
): Promise<void> {
  await sql.query(insertKnowledgeAuditSql, [
    audit.id,
    audit.tenantId,
    audit.clinicId,
    audit.eventType,
    audit.releaseId,
    audit.actorId,
    audit.actorRole,
    audit.correlationId,
    audit.datasetId,
    audit.contentSha256,
    audit.rowCount,
    audit.failureCode,
  ]);
}

export class PostgresKnowledgeReferenceCatalogRepository implements KnowledgeReferenceCatalogRepository {
  constructor(private readonly sql: TransactionalSqlExecutor) {}

  async listReleaseContent(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{ tenantId: string; clinicId: string; contentSha256: string }>
  > {
    const result = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      content_sha256: string;
    }>(listKnowledgeReleaseContentSql, [scope.tenantId, scope.clinicId]);
    return result.rows.map((row) => ({
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      contentSha256: row.content_sha256,
    }));
  }

  async saveStagedRelease(input: {
    release: KnowledgeReferenceReleaseRecord;
    drugs?: KnowledgeReferenceDrugRecord[];
    herbs?: KnowledgeHerbRecord[];
    formulas?: KnowledgeTcmFormulaRecord[];
    classicTexts?: KnowledgeClassicTextRecord[];
    diagnosisCodes?: KnowledgeTcmDiagnosisCodeRecord[];
    acupoints?: KnowledgeAcupointRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    const drugs = input.drugs ?? [];
    const herbs = input.herbs ?? [];
    const formulas = input.formulas ?? [];
    const classicTexts = input.classicTexts ?? [];
    const diagnosisCodes = input.diagnosisCodes ?? [];
    const acupoints = input.acupoints ?? [];
    try {
      await this.sql.transaction(async (transaction) => {
        await insertRelease(transaction, input.release);
        for (const drug of drugs) {
          await insertDrug(transaction, drug);
        }
        for (const herb of herbs) {
          await transaction.query(insertKnowledgeDrugSql, [
            herb.id,
            herb.releaseId,
            herb.tenantId,
            herb.clinicId,
            herb.drugType,
            herb.genericName,
            herb.pinyin,
            herb.aliases ? JSON.stringify(herb.aliases) : null,
            null,
            null,
            herb.nedlCode,
            null,
            null,
            null,
            herb.tcmCategory,
            herb.tcmNature,
            herb.tcmFlavor ? JSON.stringify(herb.tcmFlavor) : null,
            herb.tcmMeridians ? JSON.stringify(herb.tcmMeridians) : null,
            herb.tcmToxicity,
            herb.dataSource,
            herb.reviewStatus,
          ]);
        }
        for (const formula of formulas) {
          await transaction.query(insertKnowledgeFormulaSql, [
            formula.id,
            formula.releaseId,
            formula.tenantId,
            formula.clinicId,
            formula.formulaName,
            formula.formulaPinyin,
            JSON.stringify(formula.aliases),
            formula.sourceType,
            formula.sourceBook,
            formula.sourceChapter,
            JSON.stringify(formula.composition),
            formula.functions,
            formula.indications,
            formula.tcmPattern,
            formula.copyrightStatus,
            formula.reviewStatus,
          ]);
        }
        for (const text of classicTexts) {
          await transaction.query(insertKnowledgeClassicTextSql, [
            text.id,
            text.releaseId,
            text.tenantId,
            text.clinicId,
            text.bookTitle,
            text.bookAuthor,
            text.bookDynasty,
            text.chapterTitle,
            text.chapterNumber,
            text.contentLayer,
            text.originalText,
            null,
            null,
            null,
            null,
            text.copyrightStatus,
            text.reviewStatus,
          ]);
        }
        for (const diagnosis of diagnosisCodes) {
          await transaction.query(insertKnowledgeDiagnosisSql, [
            diagnosis.id,
            diagnosis.releaseId,
            diagnosis.tenantId,
            diagnosis.clinicId,
            diagnosis.codeSystem,
            diagnosis.code,
            diagnosis.display,
            diagnosis.codeType,
            diagnosis.parentCode,
            diagnosis.categoryLevel,
            null,
            diagnosis.reviewStatus,
          ]);
        }
        for (const point of acupoints) {
          await transaction.query(insertKnowledgeAcupointSql, [
            point.id,
            point.releaseId,
            point.tenantId,
            point.clinicId,
            point.code,
            point.chineseName,
            point.pinyin,
            point.meridianCode,
            point.meridianName,
            point.location,
            null,
            null,
            point.reviewStatus,
          ]);
        }
        await insertAudit(transaction, input.audit);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw mapUniqueViolation(error);
      }
      throw error;
    }
  }

  async persistAudit(audit: KnowledgeIngestionAuditRecord): Promise<void> {
    await insertAudit(this.sql, audit);
  }

  async listReleases(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeReviewReleaseRecord[]> {
    const result = await this.sql.query<ReleaseRow>(listKnowledgeReleasesSql, [
      scope.tenantId,
      scope.clinicId,
    ]);
    return result.rows.map(mapReleaseRow);
  }

  async getRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReviewReleaseRecord | null> {
    const result = await this.sql.query<ReleaseRow>(getKnowledgeReleaseSql, [
      scope.tenantId,
      scope.clinicId,
      scope.releaseId,
    ]);
    return result.rows[0] ? mapReleaseRow(result.rows[0]) : null;
  }

  async listIdentityRows(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
    reviewStatus?: KnowledgeReviewStatus;
  }): Promise<KnowledgeReviewIdentityRow[]> {
    const { filter, params } = identityListQuery(scope);
    const drugs = await this.sql.query<{
      drug_type: string;
      generic_name: string;
      nedl_code: string | null;
      review_status: KnowledgeReviewStatus;
    }>(
      `SELECT drug_type, generic_name, nedl_code, review_status FROM knowledge_reference_drug
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3${filter}`,
      params,
    );
    const formulas = await this.sql.query<{
      formula_name: string;
      aliases: string[] | null;
      review_status: KnowledgeReviewStatus;
    }>(
      `SELECT formula_name, aliases, review_status FROM knowledge_tcm_formula
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3${filter}`,
      params,
    );
    const classics = await this.sql.query<{
      book_title: string;
      chapter_title: string;
      review_status: KnowledgeReviewStatus;
    }>(
      `SELECT book_title, chapter_title, review_status FROM knowledge_classic_text
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3${filter}`,
      params,
    );
    const diagnoses = await this.sql.query<{
      code: string;
      display: string;
      review_status: KnowledgeReviewStatus;
    }>(
      `SELECT code, display, review_status FROM knowledge_tcm_diagnosis_code
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3${filter}`,
      params,
    );
    const points = await this.sql.query<{
      code: string;
      chinese_name: string;
      review_status: KnowledgeReviewStatus;
    }>(
      `SELECT code, chinese_name, review_status FROM knowledge_acupoint
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3${filter}`,
      params,
    );
    return [
      ...drugs.rows.map((row) => ({
        kind:
          row.drug_type === "TCM_HERB" ? ("herb" as const) : ("drug" as const),
        code: row.nedl_code ?? row.generic_name,
        displayName: row.generic_name,
        reviewStatus: row.review_status,
      })),
      ...formulas.rows.map((row) => ({
        kind: "formula" as const,
        code: row.aliases?.[0] ?? row.formula_name,
        displayName: row.formula_name,
        reviewStatus: row.review_status,
      })),
      ...classics.rows.map((row) => ({
        kind: "classic" as const,
        code: row.chapter_title,
        displayName: row.book_title,
        reviewStatus: row.review_status,
      })),
      ...diagnoses.rows.map((row) => ({
        kind: "diagnosis" as const,
        code: row.code,
        displayName: row.display,
        reviewStatus: row.review_status,
      })),
      ...points.rows.map((row) => ({
        kind: "acupoint" as const,
        code: row.code,
        displayName: row.chinese_name,
        reviewStatus: row.review_status,
      })),
    ];
  }

  async listActiveDatasets(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{
      tenantId: string;
      clinicId: string;
      datasetId: string;
      status: string;
    }>
  > {
    const result = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      dataset_id: string;
      status: string;
    }>(listKnowledgeActiveDatasetsSql, [scope.tenantId, scope.clinicId]);
    return result.rows.map((row) => ({
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      datasetId: row.dataset_id,
      status: row.status,
    }));
  }

  async saveReviewedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await runKnowledgeWriteTransaction(this.sql, async (transaction) => {
      const updated = await transaction.query(updateKnowledgeReleaseReviewSql, [
        input.release.reviewStatus,
        input.release.reviewedBy,
        input.release.reviewedAt,
        input.release.id,
        input.release.tenantId,
        input.release.clinicId,
      ]);
      if (updated.rows.length !== 1) {
        throw new KnowledgeIdentityConflictError("审核批次状态已变化。");
      }
      for (const sql of updateKnowledgeChildReviewSql) {
        await transaction.query(sql, [
          input.release.reviewStatus,
          input.release.id,
          input.release.tenantId,
          input.release.clinicId,
        ]);
      }
      await insertAudit(transaction, input.audit);
    });
  }

  async savePublishedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await runKnowledgeWriteTransaction(this.sql, async (transaction) => {
      const updated = await transaction.query(
        updateKnowledgeReleasePublishSql,
        [input.release.id, input.release.tenantId, input.release.clinicId],
      );
      if (updated.rows.length !== 1) {
        throw new KnowledgeIdentityConflictError("发布批次状态已变化。");
      }
      await insertAudit(transaction, input.audit);
    });
  }

  async listDrugs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReferenceDrugRecord[]> {
    const result = await this.sql.query<{
      id: string;
      release_id: string;
      tenant_id: string;
      clinic_id: string;
      drug_type: KnowledgeReferenceDrugRecord["drugType"];
      generic_name: string;
      pinyin: string | null;
      aliases: string[] | null;
      approval_number: string | null;
      atc_code: string | null;
      nedl_code: string | null;
      dosage_form: string | null;
      strength: string | null;
      manufacturer: string | null;
      data_source: KnowledgeReferenceDrugRecord["dataSource"];
      review_status: KnowledgeReferenceDrugRecord["reviewStatus"];
    }>(listKnowledgeDrugsSql, [
      scope.tenantId,
      scope.clinicId,
      scope.releaseId,
    ]);
    return result.rows.map((row) => ({
      id: row.id,
      releaseId: row.release_id,
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      drugType: row.drug_type,
      genericName: row.generic_name,
      pinyin: row.pinyin,
      aliases: row.aliases,
      approvalNumber: row.approval_number,
      atcCode: row.atc_code,
      nedlCode: row.nedl_code,
      dosageForm: row.dosage_form,
      strength: row.strength,
      manufacturer: row.manufacturer,
      dataSource: row.data_source,
      reviewStatus: row.review_status,
      isPatientRecord: false,
    }));
  }

  async listAudits(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeIngestionAuditRecord[]> {
    const result = await this.sql.query<{
      id: string;
      tenant_id: string;
      clinic_id: string;
      event_type: KnowledgeIngestionAuditRecord["eventType"];
      release_id: string | null;
      actor_id: string;
      actor_role: string;
      correlation_id: string;
      dataset_id: string;
      content_sha256: string | null;
      row_count: number;
      failure_code: KnowledgeIngestionAuditRecord["failureCode"];
      recorded_at: Date | string;
    }>(listKnowledgeAuditsSql, [scope.tenantId, scope.clinicId]);
    return result.rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      eventType: row.event_type,
      releaseId: row.release_id,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      correlationId: row.correlation_id,
      datasetId: row.dataset_id,
      contentSha256: row.content_sha256,
      rowCount: row.row_count,
      failureCode: row.failure_code,
      recordedAt:
        typeof row.recorded_at === "string"
          ? row.recorded_at
          : row.recorded_at.toISOString(),
    }));
  }
}
