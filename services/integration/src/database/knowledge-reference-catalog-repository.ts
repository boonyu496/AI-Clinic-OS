import {
  hasValidKnowledgeReleaseSource,
  hasIndependentDrugInstructionReview,
  canUseDrugInstructionSource,
  drugInstructionMatchesSource,
  type KnowledgeReleaseProvenance,
} from "../domain/knowledge-provenance.js";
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
import {
  ambiguousHerbCodes,
  clinicAllowsAuthoredFormula,
  clinicFormulaOperationKeyEquals,
  clinicFormulaReceiptAsPendingWrite,
  KnowledgeClinicFormulaGuardError,
  KnowledgeClinicFormulaIdempotencyConflictError,
  KnowledgeClinicFormulaWritePendingError,
  officialHerbIdentityCode,
  resolveClinicFormulaIntentRegistration,
  type ClinicFormulaOperationReceipt,
  type ClinicFormulaWriteIntent,
} from "../domain/knowledge-clinic-formula.js";
import type {
  KnowledgeReferenceCatalogRepository,
  RegisterClinicFormulaIntentInput,
  SaveClinicAuthoredFormulaInput,
} from "../ports/knowledge-reference-catalog-repository.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import { AppError } from "../errors.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

export const insertKnowledgeReleaseSql = `
INSERT INTO knowledge_ingestion_release (
  id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
  version_label, license_kind, source_url, source_revision, content_sha256,
  row_count, status, review_status, imported_by, imported_at, source_provenance
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb
)`.trim();

export const insertKnowledgeDrugSql = `
INSERT INTO knowledge_reference_drug (
  id, release_id, tenant_id, clinic_id, drug_type, generic_name, pinyin,
  aliases, approval_number, atc_code, nedl_code, dosage_form, strength,
  manufacturer, tcm_category, tcm_nature, tcm_flavor, tcm_meridians,
  tcm_toxicity, data_source, review_status, indications, tcm_pattern, source_locator
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15,
  $16, $17::jsonb, $18::jsonb, $19, $20, $21, $22, $23, $24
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
  correlation_id, dataset_id, content_sha256, row_count, failure_code, resource_id
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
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
       review_status, imported_by, imported_at, reviewed_by, reviewed_at, source_url, source_revision, source_provenance
  FROM knowledge_ingestion_release
 WHERE tenant_id = $1 AND clinic_id = $2`.trim();

export const getKnowledgeReleaseSql = `
SELECT id, tenant_id, clinic_id, dataset_id, source_kind, title, publisher,
       version_label, license_kind, content_sha256, row_count, status,
       review_status, imported_by, imported_at, reviewed_by, reviewed_at, source_url, source_revision, source_provenance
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

export const updateKnowledgeReleaseRevokeSql = `
UPDATE knowledge_ingestion_release
   SET status = 'REVOKED'
 WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
   AND status = 'ACTIVE' AND review_status = 'APPROVED'
 RETURNING id`.trim();

export const updateKnowledgeChildReviewSql = [
  `UPDATE knowledge_reference_drug SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_tcm_formula SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_classic_text SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_tcm_diagnosis_code SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
  `UPDATE knowledge_acupoint SET review_status = $1 WHERE release_id = $2 AND tenant_id = $3 AND clinic_id = $4`,
] as const;

export const insertKnowledgeDrugInstructionSql = `
INSERT INTO knowledge_reference_drug_instruction (
  id, release_id, tenant_id, clinic_id, drug_code, generic_name,
  approval_number, dosage_form, strength, indications, contraindications,
  adult_dosage, pediatric_dosage, precautions, interactions, adverse_reactions,
  source_name, source_url, version_label, published_date, review_status, manufacturer, source_file_sha256, imported_by
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb,
  $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17, $18, $19, $20, $21, $22, $23, $24
)
ON CONFLICT (tenant_id, clinic_id, release_id, drug_code) DO UPDATE SET
  generic_name = EXCLUDED.generic_name,
  approval_number = EXCLUDED.approval_number,
  dosage_form = EXCLUDED.dosage_form,
  strength = EXCLUDED.strength,
  indications = EXCLUDED.indications,
  contraindications = EXCLUDED.contraindications,
  adult_dosage = EXCLUDED.adult_dosage,
  pediatric_dosage = EXCLUDED.pediatric_dosage,
  precautions = EXCLUDED.precautions,
  interactions = EXCLUDED.interactions,
  adverse_reactions = EXCLUDED.adverse_reactions,
  source_name = EXCLUDED.source_name,
  source_url = EXCLUDED.source_url,
  version_label = EXCLUDED.version_label,
  published_date = EXCLUDED.published_date,
  review_status = EXCLUDED.review_status,
  imported_by = EXCLUDED.imported_by,
  manufacturer = EXCLUDED.manufacturer,
  source_file_sha256 = EXCLUDED.source_file_sha256,
  updated_at = CURRENT_TIMESTAMP
 WHERE knowledge_reference_drug_instruction.review_status = 'DRAFT'
 RETURNING id`.trim();

export const findActiveDrugInstructionSql = `
SELECT i.id, i.release_id, i.tenant_id, i.clinic_id, i.drug_code, i.generic_name,
       i.approval_number, i.dosage_form, i.strength, i.indications, i.contraindications,
       i.adult_dosage, i.pediatric_dosage, i.precautions, i.interactions, i.adverse_reactions,
       i.source_name, i.source_url, i.version_label, i.published_date, i.review_status, i.manufacturer, i.source_file_sha256, i.imported_by, i.reviewed_by, i.reviewed_at
  FROM knowledge_reference_drug_instruction i
  JOIN knowledge_ingestion_release r
    ON r.id = i.release_id AND r.tenant_id = i.tenant_id AND r.clinic_id = i.clinic_id
 WHERE i.tenant_id = $1 AND i.clinic_id = $2 AND i.drug_code = $3
   AND i.review_status = 'APPROVED'
   AND r.status = 'ACTIVE' AND r.review_status = 'APPROVED'
 ORDER BY i.created_at DESC
 LIMIT 1`.trim();

export const listDrugInstructionsByReleaseSql = `
SELECT id, release_id, tenant_id, clinic_id, drug_code, generic_name,
       approval_number, dosage_form, strength, indications, contraindications,
       adult_dosage, pediatric_dosage, precautions, interactions, adverse_reactions,
       source_name, source_url, version_label, published_date, review_status, manufacturer, source_file_sha256, imported_by, reviewed_by, reviewed_at
  FROM knowledge_reference_drug_instruction
 WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3
 ORDER BY drug_code ASC`.trim();

export const updateDrugInstructionReviewSql = `
UPDATE knowledge_reference_drug_instruction
   SET review_status = $1, reviewed_by = $6, reviewed_at = $7, updated_at = CURRENT_TIMESTAMP
 WHERE tenant_id = $2 AND clinic_id = $3 AND release_id = $4 AND id = $5 AND review_status = 'DRAFT'
 RETURNING id, release_id, tenant_id, clinic_id, drug_code, generic_name,
           approval_number, dosage_form, strength, indications, contraindications,
           adult_dosage, pediatric_dosage, precautions, interactions, adverse_reactions,
           source_name, source_url, version_label, published_date, review_status, manufacturer, source_file_sha256, imported_by, reviewed_by, reviewed_at`.trim();

export const listKnowledgeAuditsSql = `
SELECT id, tenant_id, clinic_id, event_type, release_id, actor_id, actor_role,
       correlation_id, dataset_id, content_sha256, row_count, failure_code,
       recorded_at, resource_id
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

async function lockKnowledgeClinicCatalog(
  sql: SqlExecutor,
  tenantId: string,
  clinicId: string,
): Promise<void> {
  await sql.query(
    `INSERT INTO knowledge_clinic_catalog_lock (tenant_id, clinic_id)
     VALUES ($1, $2)
     ON CONFLICT (tenant_id, clinic_id) DO NOTHING`,
    [tenantId, clinicId],
  );
  await sql.query(
    `SELECT tenant_id FROM knowledge_clinic_catalog_lock
      WHERE tenant_id = $1 AND clinic_id = $2
      FOR UPDATE`,
    [tenantId, clinicId],
  );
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
  source_url?: string | null;
  source_revision?: string | null;
  source_provenance?: KnowledgeReleaseProvenance | null;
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
    sourceProvenance: row.source_provenance ?? null,
    sourceUrl: row.source_url ?? null,
    sourceRevision: row.source_revision ?? null,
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
    release.sourceProvenance ? JSON.stringify(release.sourceProvenance) : null,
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
    null,
    null,
    null,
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
    audit.resourceId ?? null,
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
        await lockKnowledgeClinicCatalog(
          transaction,
          input.release.tenantId,
          input.release.clinicId,
        );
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
            herb.indications ?? null,
            herb.tcmPattern ?? null,
            herb.sourceLocator ?? null,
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
      id: string;
      release_id: string;
      drug_type: string;
      generic_name: string;
      nedl_code: string | null;
      review_status: KnowledgeReviewStatus;
      version_label: string;
    }>(
      `SELECT d.id, d.release_id, d.drug_type, d.generic_name, d.nedl_code, d.review_status,
              r.version_label
         FROM knowledge_reference_drug d
         JOIN knowledge_ingestion_release r
           ON r.id = d.release_id AND r.tenant_id = d.tenant_id AND r.clinic_id = d.clinic_id
        WHERE d.tenant_id = $1 AND d.clinic_id = $2 AND d.release_id = $3${
          scope.reviewStatus ? " AND d.review_status = $4" : ""
        }`,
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
      ...drugs.rows.map((row) => {
        const officialCode = officialHerbIdentityCode(row.nedl_code);
        const isHerb = row.drug_type === "TCM_HERB";
        return {
          kind: isHerb ? ("herb" as const) : ("drug" as const),
          code: isHerb
            ? (officialCode ?? "")
            : (officialCode ?? row.generic_name),
          displayName: row.generic_name,
          reviewStatus: row.review_status,
          id: row.id,
          releaseId: row.release_id,
          officialCode,
          sourceVersionLabel: row.version_label,
        };
      }),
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
      await lockKnowledgeClinicCatalog(
        transaction,
        input.release.tenantId,
        input.release.clinicId,
      );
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
      await lockKnowledgeClinicCatalog(
        transaction,
        input.release.tenantId,
        input.release.clinicId,
      );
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

  async saveRevokedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await runKnowledgeWriteTransaction(this.sql, async (transaction) => {
      await lockKnowledgeClinicCatalog(
        transaction,
        input.release.tenantId,
        input.release.clinicId,
      );
      const updated = await transaction.query(updateKnowledgeReleaseRevokeSql, [
        input.release.id,
        input.release.tenantId,
        input.release.clinicId,
      ]);
      if (updated.rows.length !== 1) {
        throw new KnowledgeIdentityConflictError("撤回批次状态已变化。");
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
      resource_id?: string | null;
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
      resourceId: row.resource_id ?? null,
      recordedAt:
        typeof row.recorded_at === "string"
          ? row.recorded_at
          : row.recorded_at.toISOString(),
    }));
  }

  async listFormulas(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeTcmFormulaRecord[]> {
    const result = await this.sql.query<{
      id: string;
      release_id: string;
      tenant_id: string;
      clinic_id: string;
      formula_name: string;
      formula_pinyin: string | null;
      aliases: string[] | null;
      source_type: KnowledgeTcmFormulaRecord["sourceType"];
      source_book: string | null;
      source_chapter: string | null;
      composition: KnowledgeTcmFormulaRecord["composition"];
      functions: string | null;
      indications: string | null;
      tcm_pattern: string | null;
      copyright_status: KnowledgeTcmFormulaRecord["copyrightStatus"];
      review_status: KnowledgeTcmFormulaRecord["reviewStatus"];
    }>(
      `SELECT id, release_id, tenant_id, clinic_id, formula_name, formula_pinyin, aliases,
              source_type, source_book, source_chapter, composition, functions,
              indications, tcm_pattern, copyright_status, review_status
         FROM knowledge_tcm_formula
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3`,
      [scope.tenantId, scope.clinicId, scope.releaseId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      releaseId: row.release_id,
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      formulaCode: row.aliases?.[0] ?? "",
      formulaName: row.formula_name,
      formulaPinyin: row.formula_pinyin,
      aliases: row.aliases ?? [],
      sourceType: row.source_type,
      sourceBook: row.source_book,
      sourceChapter: row.source_chapter,
      composition: row.composition,
      functions: row.functions,
      indications: row.indications,
      tcmPattern: row.tcm_pattern,
      copyrightStatus: row.copyright_status,
      reviewStatus: row.review_status,
    }));
  }

  async listHerbs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeHerbRecord[]> {
    const result = await this.sql.query<{
      id: string;
      release_id: string;
      tenant_id: string;
      clinic_id: string;
      generic_name: string;
      pinyin: string | null;
      aliases: string[] | null;
      nedl_code: string;
      tcm_category: string | null;
      tcm_nature: string | null;
      tcm_flavor: string[] | null;
      tcm_meridians: string[] | null;
      tcm_toxicity: string | null;
      data_source: KnowledgeHerbRecord["dataSource"];
      review_status: KnowledgeHerbRecord["reviewStatus"];
      indications: string | null;
      tcm_pattern: string | null;
      source_locator: string | null;
      dosage_form: string | null;
      strength: string | null;
    }>(
      `SELECT id, release_id, tenant_id, clinic_id, generic_name, pinyin, aliases,
              nedl_code, tcm_category, tcm_nature, tcm_flavor, tcm_meridians,
              tcm_toxicity, data_source, review_status, indications, tcm_pattern,
              source_locator, dosage_form, strength
         FROM knowledge_reference_drug
        WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3
          AND drug_type = 'TCM_HERB'`,
      [scope.tenantId, scope.clinicId, scope.releaseId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      releaseId: row.release_id,
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      drugType: "TCM_HERB",
      genericName: row.generic_name,
      pinyin: row.pinyin,
      aliases: row.aliases,
      nedlCode: row.nedl_code,
      tcmCategory: row.tcm_category,
      tcmNature: row.tcm_nature,
      tcmFlavor: row.tcm_flavor,
      tcmMeridians: row.tcm_meridians,
      tcmToxicity: row.tcm_toxicity,
      dataSource: row.data_source,
      reviewStatus: row.review_status,
      indications: row.indications,
      tcmPattern: row.tcm_pattern,
      sourceLocator: row.source_locator,
      dosageForm: row.dosage_form,
      strength: row.strength,
      isPatientRecord: false,
    }));
  }

  async findClinicFormulaPendingWrite(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ClinicFormulaWriteIntent | null> {
    const result = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      audit_id: string;
      release_id: string;
      payload_hash: string;
      status: ClinicFormulaWriteIntent["status"];
      formula_code: string;
      correlation_id: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
              status, formula_code, correlation_id, created_at, updated_at
         FROM knowledge_clinic_formula_write_intent
        WHERE tenant_id = $1 AND clinic_id = $2`,
      [scope.tenantId, scope.clinicId],
    );
    const row = result.rows[0];
    if (row) {
      return {
        tenantId: row.tenant_id,
        clinicId: row.clinic_id,
        actorId: row.actor_id,
        auditId: row.audit_id,
        releaseId: row.release_id,
        payloadHash: row.payload_hash,
        status: row.status,
        formulaCode: row.formula_code,
        correlationId: row.correlation_id,
        createdAt: iso(row.created_at) ?? "",
        updatedAt: iso(row.updated_at) ?? "",
      };
    }
    const receipt = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      audit_id: string;
      release_id: string;
      payload_hash: string;
      status: ClinicFormulaOperationReceipt["status"];
      formula_code: string;
      formula_name: string;
      correlation_id: string;
      created_at: Date | string;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
              status, formula_code, formula_name, correlation_id, created_at
         FROM knowledge_clinic_formula_operation_receipt
        WHERE tenant_id = $1 AND clinic_id = $2 AND status = 'OUTCOME_UNKNOWN'
        ORDER BY created_at DESC
        LIMIT 1`,
      [scope.tenantId, scope.clinicId],
    );
    const latest = receipt.rows[0];
    if (!latest) return null;
    return clinicFormulaReceiptAsPendingWrite({
      tenantId: latest.tenant_id,
      clinicId: latest.clinic_id,
      actorId: latest.actor_id,
      auditId: latest.audit_id,
      releaseId: latest.release_id,
      payloadHash: latest.payload_hash,
      status: latest.status,
      formulaCode: latest.formula_code,
      formulaName: latest.formula_name,
      correlationId: latest.correlation_id,
      createdAt: iso(latest.created_at) ?? "",
    });
  }

  async findOwnClinicFormulaLatestReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
  }): Promise<ClinicFormulaOperationReceipt | null> {
    const result = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      audit_id: string;
      release_id: string;
      payload_hash: string;
      status: ClinicFormulaOperationReceipt["status"];
      formula_code: string;
      formula_name: string;
      correlation_id: string;
      created_at: Date | string;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
              status, formula_code, formula_name, correlation_id, created_at
         FROM knowledge_clinic_formula_operation_receipt
        WHERE tenant_id = $1 AND clinic_id = $2 AND actor_id = $3
        ORDER BY created_at DESC
        LIMIT 1`,
      [input.tenantId, input.clinicId, input.actorId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return mapFormulaReceiptRow(row);
  }

  async findClinicFormulaReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<ClinicFormulaOperationReceipt | null> {
    const result = await this.sql.query<{
      tenant_id: string;
      clinic_id: string;
      actor_id: string;
      audit_id: string;
      release_id: string;
      payload_hash: string;
      status: ClinicFormulaOperationReceipt["status"];
      formula_code: string;
      formula_name: string;
      correlation_id: string;
      created_at: Date | string;
    }>(
      `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
              status, formula_code, formula_name, correlation_id, created_at
         FROM knowledge_clinic_formula_operation_receipt
        WHERE tenant_id = $1 AND clinic_id = $2 AND actor_id = $3 AND audit_id = $4`,
      [input.tenantId, input.clinicId, input.actorId, input.auditId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      tenantId: row.tenant_id,
      clinicId: row.clinic_id,
      actorId: row.actor_id,
      auditId: row.audit_id,
      releaseId: row.release_id,
      payloadHash: row.payload_hash,
      status: row.status,
      formulaCode: row.formula_code,
      formulaName: row.formula_name,
      correlationId: row.correlation_id,
      createdAt: iso(row.created_at) ?? "",
    };
  }

  async registerClinicFormulaIntent(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<
    | { kind: "proceed" }
    | { kind: "replay"; receipt: ClinicFormulaOperationReceipt }
    | { kind: "unknown"; receipt: ClinicFormulaOperationReceipt }
  > {
    return this.sql.transaction(async (trx) => {
      await lockKnowledgeClinicCatalog(trx, input.tenantId, input.clinicId);
      const locked = await trx.query<{
        tenant_id: string;
        clinic_id: string;
        actor_id: string;
        audit_id: string;
        release_id: string;
        payload_hash: string;
        status: ClinicFormulaWriteIntent["status"];
        formula_code: string;
        correlation_id: string;
        created_at: Date | string;
        updated_at: Date | string;
      }>(
        `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
                status, formula_code, correlation_id, created_at, updated_at
           FROM knowledge_clinic_formula_write_intent
          WHERE tenant_id = $1 AND clinic_id = $2
          FOR UPDATE`,
        [input.tenantId, input.clinicId],
      );
      const pendingIntent = locked.rows[0]
        ? {
            tenantId: locked.rows[0].tenant_id,
            clinicId: locked.rows[0].clinic_id,
            actorId: locked.rows[0].actor_id,
            auditId: locked.rows[0].audit_id,
            releaseId: locked.rows[0].release_id,
            payloadHash: locked.rows[0].payload_hash,
            status: locked.rows[0].status,
            formulaCode: locked.rows[0].formula_code,
            correlationId: locked.rows[0].correlation_id,
            createdAt: iso(locked.rows[0].created_at) ?? "",
            updatedAt: iso(locked.rows[0].updated_at) ?? "",
          }
        : null;
      const unknownReceipts = await trx.query<{
        tenant_id: string;
        clinic_id: string;
        actor_id: string;
        audit_id: string;
        release_id: string;
        payload_hash: string;
        status: ClinicFormulaOperationReceipt["status"];
        formula_code: string;
        formula_name: string;
        correlation_id: string;
        created_at: Date | string;
      }>(
        `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
                status, formula_code, formula_name, correlation_id, created_at
           FROM knowledge_clinic_formula_operation_receipt
          WHERE tenant_id = $1 AND clinic_id = $2 AND status = 'OUTCOME_UNKNOWN'
          FOR UPDATE`,
        [input.tenantId, input.clinicId],
      );
      const otherUnknown = unknownReceipts.rows.find(
        (row) => row.audit_id !== input.auditId,
      );
      const matchingUnknown = unknownReceipts.rows.find(
        (row) => row.audit_id === input.auditId,
      );
      const pending =
        pendingIntent ??
        (otherUnknown
          ? clinicFormulaReceiptAsPendingWrite(
              mapFormulaReceiptRow(otherUnknown),
            )
          : matchingUnknown
            ? clinicFormulaReceiptAsPendingWrite(
                mapFormulaReceiptRow(matchingUnknown),
              )
            : null);
      const receipt = await selectFormulaReceiptForUpdate(trx, input);
      const resolved = resolveClinicFormulaIntentRegistration({
        auditId: input.auditId,
        releaseId: input.releaseId,
        payloadHash: input.payloadHash,
        formulaName: input.formulaName,
        pending,
        receipt,
      });
      if (resolved.kind !== "proceed") return resolved;
      await trx.query(
        `INSERT INTO knowledge_clinic_formula_write_intent (
           tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
           status, formula_code, correlation_id, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          input.tenantId,
          input.clinicId,
          input.actorId,
          input.auditId,
          input.releaseId,
          input.payloadHash,
          "IN_PROGRESS",
          input.formulaCode,
          input.correlationId,
          input.recordedAt,
          input.recordedAt,
        ],
      );
      return { kind: "proceed" as const };
    });
  }

  async saveClinicAuthoredFormula(
    input: SaveClinicAuthoredFormulaInput,
  ): Promise<{ replayed: boolean }> {
    try {
      return await this.sql.transaction(async (trx) => {
        await lockKnowledgeClinicCatalog(
          trx,
          input.release.tenantId,
          input.release.clinicId,
        );
        const receipt = await selectFormulaReceiptForUpdate(trx, {
          tenantId: input.release.tenantId,
          clinicId: input.release.clinicId,
          actorId: input.actorId,
          auditId: input.audit.id,
        });
        if (receipt) {
          if (
            !clinicFormulaOperationKeyEquals(receipt, {
              auditId: input.audit.id,
              releaseId: input.release.id,
              payloadHash: input.payloadHash,
            })
          ) {
            throw new KnowledgeClinicFormulaIdempotencyConflictError();
          }
          if (receipt.status === "SUCCEEDED") {
            return { replayed: true };
          }
          if (receipt.status === "CONFIRMED_ABSENT") {
            throw new KnowledgeClinicFormulaIdempotencyConflictError(
              "原操作键已对账为未见提交，不能再用于新写入。",
            );
          }
        }
        const profile = await trx.query<{ medicine_type: string }>(
          `SELECT medicine_type FROM clinic_medical_profile
            WHERE tenant_id = $1 AND clinic_id = $2
            FOR UPDATE`,
          [input.release.tenantId, input.release.clinicId],
        );
        const medicineType = profile.rows[0]?.medicine_type ?? null;
        if (
          !clinicAllowsAuthoredFormula({
            configured: Boolean(profile.rows[0]),
            medicineType:
              medicineType === "TCM" ||
              medicineType === "INTEGRATED" ||
              medicineType === "WESTERN"
                ? medicineType
                : null,
          })
        ) {
          throw new KnowledgeClinicFormulaGuardError(
            "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED",
            "仅已配置中医或中西医结合的诊所可以录入自有方剂，未配置或西医诊所不得猜测中医。",
          );
        }
        const sourceIds = [...input.herbSources].sort((left, right) =>
          left.sourceRowId.localeCompare(right.sourceRowId),
        );
        const compositionCodes = [
          ...new Set(sourceIds.map((source) => source.code)),
        ];
        if (compositionCodes.length > 0) {
          const live = await trx.query<{
            id: string;
            release_id: string;
            generic_name: string;
            nedl_code: string | null;
            version_label: string;
          }>(
            `SELECT d.id, d.release_id, d.generic_name, d.nedl_code, r.version_label
               FROM knowledge_reference_drug d
               JOIN knowledge_ingestion_release r
                 ON r.id = d.release_id AND r.tenant_id = d.tenant_id AND r.clinic_id = d.clinic_id
              WHERE d.tenant_id = $1 AND d.clinic_id = $2
                AND d.drug_type = 'TCM_HERB'
                AND d.review_status = 'APPROVED'
                AND r.status = 'ACTIVE'
                AND r.review_status = 'APPROVED'
                AND d.nedl_code = ANY($3::text[])
              FOR UPDATE OF d, r`,
            [input.release.tenantId, input.release.clinicId, compositionCodes],
          );
          const liveIdentities = live.rows.flatMap((row) => {
            const code = officialHerbIdentityCode(row.nedl_code);
            if (!code) return [];
            return [
              {
                code,
                displayName: row.generic_name,
                sourceReleaseId: row.release_id,
                sourceRowId: row.id,
                sourceVersionLabel: row.version_label,
              },
            ];
          });
          const ambiguous = ambiguousHerbCodes(liveIdentities);
          for (const source of sourceIds) {
            if (ambiguous.has(source.code)) {
              throw new KnowledgeClinicFormulaGuardError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                `饮片编码 ${source.code} 指向多条不等价已发布身份，必须先消除编码歧义。`,
              );
            }
          }
        }
        for (const source of sourceIds) {
          await trx.query(
            `SELECT id, status, review_status, version_label
               FROM knowledge_ingestion_release
              WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3
              FOR UPDATE`,
            [
              input.release.tenantId,
              input.release.clinicId,
              source.sourceReleaseId,
            ],
          );
          const herb = await trx.query<{
            id: string;
            release_id: string;
            drug_type: string;
            nedl_code: string | null;
            review_status: string;
            version_label: string;
            status: string;
            release_review_status: string;
          }>(
            `SELECT d.id, d.release_id, d.drug_type, d.nedl_code, d.review_status,
                    r.version_label, r.status, r.review_status AS release_review_status
               FROM knowledge_reference_drug d
               JOIN knowledge_ingestion_release r
                 ON r.id = d.release_id AND r.tenant_id = d.tenant_id AND r.clinic_id = d.clinic_id
              WHERE d.tenant_id = $1 AND d.clinic_id = $2 AND d.id = $3
              FOR UPDATE OF d, r`,
            [
              input.release.tenantId,
              input.release.clinicId,
              source.sourceRowId,
            ],
          );
          const row = herb.rows[0];
          const officialCode = officialHerbIdentityCode(row?.nedl_code);
          if (
            !row ||
            row.release_id !== source.sourceReleaseId ||
            row.drug_type !== "TCM_HERB" ||
            row.review_status !== "APPROVED" ||
            row.status !== "ACTIVE" ||
            row.release_review_status !== "APPROVED" ||
            officialCode !== source.code ||
            row.version_label !== source.sourceVersionLabel
          ) {
            throw new KnowledgeClinicFormulaGuardError(
              "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
              `组成引用了本诊所未发布、未审核或空正式编码的饮片 ${source.code}。`,
            );
          }
        }
        await insertRelease(trx, input.release);
        await trx.query(insertKnowledgeFormulaSql, [
          input.formula.id,
          input.formula.releaseId,
          input.formula.tenantId,
          input.formula.clinicId,
          input.formula.formulaName,
          input.formula.formulaPinyin,
          JSON.stringify(input.formula.aliases),
          input.formula.sourceType,
          input.formula.sourceBook,
          input.formula.sourceChapter,
          JSON.stringify(input.formula.composition),
          input.formula.functions,
          input.formula.indications,
          input.formula.tcmPattern,
          input.formula.copyrightStatus,
          input.formula.reviewStatus,
        ]);
        await insertAudit(trx, input.audit);
        await trx.query(
          `INSERT INTO knowledge_clinic_formula_operation_receipt (
             tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
             status, formula_code, formula_name, correlation_id, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            input.release.tenantId,
            input.release.clinicId,
            input.actorId,
            input.audit.id,
            input.release.id,
            input.payloadHash,
            "SUCCEEDED",
            input.formula.formulaCode,
            input.formula.formulaName,
            input.audit.correlationId,
            input.audit.recordedAt,
          ],
        );
        await trx.query(
          `DELETE FROM knowledge_clinic_formula_write_intent
            WHERE tenant_id = $1 AND clinic_id = $2
              AND actor_id = $3 AND audit_id = $4`,
          [
            input.release.tenantId,
            input.release.clinicId,
            input.actorId,
            input.audit.id,
          ],
        );
        return { replayed: false };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        throw new KnowledgeWriteOutcomeUnknownError();
      }
      if (isUniqueViolation(error)) {
        throw mapUniqueViolation(error);
      }
      throw error;
    }
  }

  async markClinicFormulaOutcomeUnknown(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<void> {
    await this.sql.query(
      `UPDATE knowledge_clinic_formula_write_intent
          SET status = 'OUTCOME_UNKNOWN', updated_at = $4
        WHERE tenant_id = $1 AND clinic_id = $2 AND audit_id = $3`,
      [input.tenantId, input.clinicId, input.auditId, input.recordedAt],
    );
    await this.sql.query(
      `INSERT INTO knowledge_clinic_formula_operation_receipt (
         tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
         status, formula_code, formula_name, correlation_id, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (tenant_id, clinic_id, actor_id, audit_id)
       DO NOTHING`,
      [
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.auditId,
        input.releaseId,
        input.payloadHash,
        "OUTCOME_UNKNOWN",
        input.formulaCode,
        input.formulaName,
        input.correlationId,
        input.recordedAt,
      ],
    );
  }

  async confirmClinicFormulaAbsent(
    input: RegisterClinicFormulaIntentInput & { actorRole: string },
  ): Promise<ClinicFormulaOperationReceipt> {
    return this.sql.transaction(async (trx) => {
      await lockKnowledgeClinicCatalog(trx, input.tenantId, input.clinicId);
      const pendingIntent = await trx.query<{
        actor_id: string;
        audit_id: string;
        release_id: string;
        payload_hash: string;
        formula_code: string;
        correlation_id: string;
        created_at: Date | string;
      }>(
        `SELECT actor_id, audit_id, release_id, payload_hash, formula_code,
                correlation_id, created_at
           FROM knowledge_clinic_formula_write_intent
          WHERE tenant_id = $1 AND clinic_id = $2
          FOR UPDATE`,
        [input.tenantId, input.clinicId],
      );
      const intent = pendingIntent.rows[0];
      if (intent && intent.actor_id !== input.actorId) {
        throw new KnowledgeClinicFormulaWritePendingError();
      }
      if (
        intent &&
        (intent.audit_id !== input.auditId ||
          intent.release_id !== input.releaseId ||
          intent.payload_hash !== input.payloadHash)
      ) {
        throw new KnowledgeClinicFormulaIdempotencyConflictError();
      }
      const unknownOthers = await trx.query<{ actor_id: string }>(
        `SELECT actor_id FROM knowledge_clinic_formula_operation_receipt
          WHERE tenant_id = $1 AND clinic_id = $2 AND status = 'OUTCOME_UNKNOWN'
            AND NOT (actor_id = $3 AND audit_id = $4)
          FOR UPDATE`,
        [input.tenantId, input.clinicId, input.actorId, input.auditId],
      );
      if (unknownOthers.rows[0]) {
        throw new KnowledgeClinicFormulaWritePendingError();
      }
      const existing = await selectFormulaReceiptForUpdate(trx, input);
      if (existing) {
        if (
          existing.releaseId !== input.releaseId ||
          existing.payloadHash !== input.payloadHash
        ) {
          throw new KnowledgeClinicFormulaIdempotencyConflictError();
        }
        if (existing.status === "SUCCEEDED") {
          throw new KnowledgeClinicFormulaIdempotencyConflictError(
            "原操作已成功落库，不能对账为未见提交。",
          );
        }
        if (existing.status === "CONFIRMED_ABSENT") {
          return existing;
        }
      }
      const release = await trx.query<{ id: string }>(
        `SELECT id FROM knowledge_ingestion_release
          WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
        [input.tenantId, input.clinicId, input.releaseId],
      );
      const successAudit = await trx.query<{ id: string }>(
        `SELECT id FROM knowledge_ingestion_audit
          WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3
            AND event_type = 'KNOWLEDGE_CLINIC_FORMULA_AUTHORED'
            AND failure_code IS NULL`,
        [input.tenantId, input.clinicId, input.auditId],
      );
      if (release.rows[0] || successAudit.rows[0]) {
        throw new KnowledgeClinicFormulaIdempotencyConflictError(
          "原操作已留下批次或成功审计，不能对账为未见提交。",
        );
      }
      await trx.query(
        `INSERT INTO knowledge_clinic_formula_operation_receipt (
           tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
           status, formula_code, formula_name, correlation_id, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (tenant_id, clinic_id, actor_id, audit_id)
         DO UPDATE SET status = 'CONFIRMED_ABSENT'`,
        [
          input.tenantId,
          input.clinicId,
          input.actorId,
          input.auditId,
          input.releaseId,
          input.payloadHash,
          "CONFIRMED_ABSENT",
          input.formulaCode,
          input.formulaName,
          input.correlationId,
          input.recordedAt,
        ],
      );
      await trx.query(
        `DELETE FROM knowledge_clinic_formula_write_intent
          WHERE tenant_id = $1 AND clinic_id = $2
            AND actor_id = $3 AND audit_id = $4`,
        [input.tenantId, input.clinicId, input.actorId, input.auditId],
      );
      await insertAudit(trx, {
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_CLINIC_FORMULA_RECONCILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: input.payloadHash,
        rowCount: 0,
        failureCode: null,
        recordedAt: input.recordedAt,
      });
      return {
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        auditId: input.auditId,
        releaseId: input.releaseId,
        payloadHash: input.payloadHash,
        status: "CONFIRMED_ABSENT",
        formulaCode: input.formulaCode,
        formulaName: input.formulaName,
        correlationId: input.correlationId,
        createdAt: input.recordedAt,
      };
    });
  }

  async clearClinicFormulaIntent(scope: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<void> {
    await this.sql.query(
      `DELETE FROM knowledge_clinic_formula_write_intent
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND audit_id = $4
          AND status = 'IN_PROGRESS'`,
      [scope.tenantId, scope.clinicId, scope.actorId, scope.auditId],
    );
  }

  async saveDrugInstructions(input: {
    releaseId: string;
    tenantId: string;
    clinicId: string;
    instructions: readonly StructuredDrugInstruction[];
    audit?: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await runKnowledgeWriteTransaction(this.sql, async (trx) => {
      const releaseRows = await trx.query<ReleaseRow>(
        getKnowledgeReleaseSql + " FOR UPDATE",
        [input.tenantId, input.clinicId, input.releaseId],
      );
      const release = releaseRows.rows[0]
        ? mapReleaseRow(releaseRows.rows[0])
        : null;
      if (
        !release ||
        release.status !== "STAGED" ||
        release.reviewStatus !== "DRAFT"
      )
        throw new AppError(
          409,
          "KNOWLEDGE_RELEASE_NOT_STAGED",
          "批次已非草稿，禁止追加/覆盖说明书。",
        );
      if (!canUseDrugInstructionSource(release))
        throw new AppError(
          409,
          "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
          "此批次缺少说明书许可原件与产品映射。",
        );
      const drugs = (
        await trx.query<{
          id: string;
          nedl_code: string | null;
          generic_name: string;
          approval_number: string | null;
          dosage_form: string | null;
          strength: string | null;
          manufacturer: string | null;
        }>(listKnowledgeDrugsSql, [
          input.tenantId,
          input.clinicId,
          input.releaseId,
        ])
      ).rows.map((row) => ({
        id: row.id,
        nedlCode: row.nedl_code,
        genericName: row.generic_name,
        approvalNumber: row.approval_number,
        dosageForm: row.dosage_form,
        strength: row.strength,
        manufacturer: row.manufacturer,
      }));
      if (release.licenseKind !== "SYNTHETIC_TEST_ONLY" && !input.audit)
        throw new AppError(
          503,
          "KNOWLEDGE_REVIEW_AUDIT_FAILED",
          "许可说明书写入必须同事务审计。",
        );
      for (const inst of input.instructions) {
        if (
          inst.releaseId !== input.releaseId ||
          inst.tenantId !== input.tenantId ||
          inst.clinicId !== input.clinicId ||
          inst.reviewStatus !== "DRAFT" ||
          !drugInstructionMatchesSource(inst, release, drugs)
        )
          throw new AppError(
            409,
            "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
            "说明书必须绑定同scope许可原件与明确产品。",
          );
        const inserted = await trx.query(insertKnowledgeDrugInstructionSql, [
          inst.id,
          inst.releaseId,
          inst.tenantId,
          inst.clinicId,
          inst.drugCode,
          inst.genericName,
          inst.approvalNumber ?? null,
          inst.dosageForm ?? null,
          inst.strength ?? null,
          JSON.stringify(inst.indications),
          JSON.stringify(inst.contraindications),
          JSON.stringify(inst.adultDosage),
          inst.pediatricDosage ? JSON.stringify(inst.pediatricDosage) : null,
          inst.precautions ? JSON.stringify(inst.precautions) : null,
          inst.interactions ? JSON.stringify(inst.interactions) : null,
          inst.adverseReactions ? JSON.stringify(inst.adverseReactions) : null,
          inst.sourceName,
          inst.sourceUrl ?? null,
          inst.versionLabel,
          inst.publishedDate ?? null,
          inst.reviewStatus,
          inst.manufacturer ?? null,
          inst.sourceFileSha256 ?? null,
          inst.importedBy ?? input.audit?.actorId ?? null,
        ]);
        if (!inserted.rows.length)
          throw new AppError(
            409,
            "KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT",
            "已审核说明书不可覆盖；须新建后继批次。",
          );
      }
      if (input.audit) {
        await insertAudit(trx, input.audit);
      }
    });
  }

  async findActiveDrugInstruction(scope: {
    tenantId: string;
    clinicId: string;
    drugCode: string;
  }): Promise<StructuredDrugInstruction | null> {
    const result = await this.sql.query<KnowledgeDrugInstructionDbRow>(
      findActiveDrugInstructionSql,
      [scope.tenantId, scope.clinicId, scope.drugCode],
    );
    const row = result.rows[0];
    if (!row) return null;
    const instruction = mapDrugInstructionRow(row);
    const release = await this.getRelease({
      ...scope,
      releaseId: instruction.releaseId,
    });
    if (
      !release ||
      release.status !== "ACTIVE" ||
      release.reviewStatus !== "APPROVED" ||
      !hasValidKnowledgeReleaseSource(release, new Date(), true) ||
      !hasIndependentDrugInstructionReview(instruction, release) ||
      !drugInstructionMatchesSource(
        instruction,
        release,
        await this.listDrugs({ ...scope, releaseId: instruction.releaseId }),
      )
    )
      return null;
    return instruction;
  }

  async listDrugInstructionsByRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<StructuredDrugInstruction[]> {
    const result = await this.sql.query<KnowledgeDrugInstructionDbRow>(
      listDrugInstructionsByReleaseSql,
      [scope.tenantId, scope.clinicId, scope.releaseId],
    );
    return result.rows.map(mapDrugInstructionRow);
  }

  async reviewDrugInstruction(input: {
    instructionId: string;
    releaseId: string;
    tenantId: string;
    clinicId: string;
    reviewStatus: "APPROVED" | "REJECTED";
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<StructuredDrugInstruction> {
    return await runKnowledgeWriteTransaction(this.sql, async (trx) => {
      const releases = await trx.query<ReleaseRow>(
        getKnowledgeReleaseSql + " FOR UPDATE",
        [input.tenantId, input.clinicId, input.releaseId],
      );
      const release = releases.rows[0] ? mapReleaseRow(releases.rows[0]) : null;
      if (
        !release ||
        release.status !== "STAGED" ||
        release.reviewStatus !== "DRAFT"
      )
        throw new AppError(
          409,
          "KNOWLEDGE_RELEASE_NOT_STAGED",
          "只能审核草稿批次说明书。",
        );
      if (
        input.reviewStatus === "APPROVED" &&
        !canUseDrugInstructionSource(release)
      )
        throw new AppError(
          409,
          "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
          "没有有效说明书许可原件。",
        );
      const scopedRepository = new PostgresKnowledgeReferenceCatalogRepository({
        query: (text, values) => trx.query(text, values),
        transaction: async (work) => work(trx),
      });
      const instructions =
        await scopedRepository.listDrugInstructionsByRelease(input);
      const instruction = instructions.find(
        (item) => item.id === input.instructionId,
      );
      if (
        input.reviewStatus === "APPROVED" &&
        instruction &&
        !drugInstructionMatchesSource(
          instruction,
          release,
          await scopedRepository.listDrugs(input),
        )
      )
        throw new AppError(
          409,
          "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
          "说明书原件与产品映射无效。",
        );
      if (
        instruction &&
        release.licenseKind !== "SYNTHETIC_TEST_ONLY" &&
        (!instruction.importedBy ||
          instruction.importedBy === input.audit.actorId)
      )
        throw new AppError(
          403,
          "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
          "说明书导入者不得自审，旧行须新建后继。",
        );
      const result = await trx.query<KnowledgeDrugInstructionDbRow>(
        updateDrugInstructionReviewSql,
        [
          input.reviewStatus,
          input.tenantId,
          input.clinicId,
          input.releaseId,
          input.instructionId,
          input.audit.actorId,
          input.audit.recordedAt,
        ],
      );
      const row = result.rows[0];
      if (!row) {
        const check = await trx.query<{ review_status: string }>(
          `SELECT review_status FROM knowledge_reference_drug_instruction
            WHERE tenant_id = $1 AND clinic_id = $2 AND release_id = $3 AND id = $4`,
          [
            input.tenantId,
            input.clinicId,
            input.releaseId,
            input.instructionId,
          ],
        );
        if (check.rows.length === 0) {
          throw new AppError(
            404,
            "DRUG_INSTRUCTION_NOT_FOUND",
            "未找到指定西药说明书。",
          );
        }
        throw new AppError(
          409,
          "KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT",
          "只有草稿状态的西药说明书才能进行审核。",
        );
      }
      await insertAudit(trx, input.audit);
      return mapDrugInstructionRow(row);
    });
  }
}

function mapFormulaReceiptRow(row: {
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  audit_id: string;
  release_id: string;
  payload_hash: string;
  status: ClinicFormulaOperationReceipt["status"];
  formula_code: string;
  formula_name: string;
  correlation_id: string;
  created_at: Date | string;
}): ClinicFormulaOperationReceipt {
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    actorId: row.actor_id,
    auditId: row.audit_id,
    releaseId: row.release_id,
    payloadHash: row.payload_hash,
    status: row.status,
    formulaCode: row.formula_code,
    formulaName: row.formula_name,
    correlationId: row.correlation_id,
    createdAt: iso(row.created_at) ?? "",
  };
}

async function selectFormulaReceiptForUpdate(
  sql: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  },
): Promise<ClinicFormulaOperationReceipt | null> {
  const result = await sql.query<{
    tenant_id: string;
    clinic_id: string;
    actor_id: string;
    audit_id: string;
    release_id: string;
    payload_hash: string;
    status: ClinicFormulaOperationReceipt["status"];
    formula_code: string;
    formula_name: string;
    correlation_id: string;
    created_at: Date | string;
  }>(
    `SELECT tenant_id, clinic_id, actor_id, audit_id, release_id, payload_hash,
            status, formula_code, formula_name, correlation_id, created_at
       FROM knowledge_clinic_formula_operation_receipt
      WHERE tenant_id = $1 AND clinic_id = $2 AND actor_id = $3 AND audit_id = $4
      FOR UPDATE`,
    [input.tenantId, input.clinicId, input.actorId, input.auditId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return mapFormulaReceiptRow(row);
}

function parseJsonIfNeeded<T>(val: unknown, fallback: T): T {
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  if (val && typeof val === "object") {
    return val as T;
  }
  return fallback;
}

export interface KnowledgeDrugInstructionDbRow {
  id: string;
  release_id: string;
  tenant_id: string;
  clinic_id: string;
  drug_code: string;
  generic_name: string;
  approval_number: string | null;
  dosage_form: string | null;
  strength: string | null;
  manufacturer?: string | null;
  source_file_sha256?: string | null;
  imported_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | Date | null;
  indications: unknown;
  contraindications: unknown;
  adult_dosage: unknown;
  pediatric_dosage: unknown | null;
  precautions: unknown | null;
  interactions: unknown | null;
  adverse_reactions: unknown | null;
  source_name: string;
  source_url: string | null;
  version_label: string;
  published_date: string | null;
  review_status: "DRAFT" | "APPROVED" | "REJECTED";
}

function mapDrugInstructionRow(
  row: KnowledgeDrugInstructionDbRow,
): StructuredDrugInstruction {
  const adult = parseJsonIfNeeded<
    StructuredDrugInstruction["adultDosage"] | null
  >(row.adult_dosage, null);
  if (!adult) {
    throw new Error("西药说明书行成人用法用量数据损坏。");
  }
  return {
    id: row.id,
    releaseId: row.release_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    drugCode: row.drug_code,
    genericName: row.generic_name,
    approvalNumber: row.approval_number ?? null,
    dosageForm: row.dosage_form ?? null,
    strength: row.strength ?? null,
    manufacturer: row.manufacturer ?? null,
    sourceFileSha256: row.source_file_sha256 ?? null,
    importedBy: row.imported_by ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: iso(row.reviewed_at ?? null),
    indications: parseJsonIfNeeded<StructuredDrugInstruction["indications"]>(
      row.indications,
      [],
    ),
    contraindications: parseJsonIfNeeded<
      StructuredDrugInstruction["contraindications"]
    >(row.contraindications, []),
    adultDosage: adult,
    pediatricDosage: row.pediatric_dosage
      ? parseJsonIfNeeded<StructuredDrugInstruction["pediatricDosage"]>(
          row.pediatric_dosage,
          null,
        )
      : null,
    precautions: row.precautions
      ? parseJsonIfNeeded<string[]>(row.precautions, [])
      : [],
    interactions: row.interactions
      ? parseJsonIfNeeded<StructuredDrugInstruction["interactions"]>(
          row.interactions,
          [],
        )
      : [],
    adverseReactions: row.adverse_reactions
      ? parseJsonIfNeeded<string[]>(row.adverse_reactions, [])
      : [],
    sourceName: row.source_name,
    sourceUrl: row.source_url ?? null,
    versionLabel: row.version_label,
    publishedDate: row.published_date ?? null,
    reviewStatus: row.review_status,
  };
}
