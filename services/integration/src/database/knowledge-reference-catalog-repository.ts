import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeReferenceDrugRecord,
  type KnowledgeReferenceReleaseRecord,
} from "../domain/knowledge-western-ingestion.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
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
  manufacturer, data_source, review_status
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16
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
    drugs: KnowledgeReferenceDrugRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    try {
      await this.sql.transaction(async (transaction) => {
        await insertRelease(transaction, input.release);
        for (const drug of input.drugs) {
          await insertDrug(transaction, drug);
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
      review_status: "DRAFT";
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
