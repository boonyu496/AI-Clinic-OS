import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  validateDiagnosisCatalogPreview,
  type DiagnosisCatalogPreview,
} from "../domain/diagnosis-catalog-preview.js";
import {
  catalogReviewSchema,
  validateSourceUseReceipt,
  type CatalogActor,
  type CatalogOperation,
  type CatalogOperationResult,
  type CatalogReview,
  type DiagnosisCatalogRelease,
  type SourceUseReceipt,
} from "../domain/diagnosis-catalog-release.js";
import type { DiagnosisCatalogReleaseRepository } from "../ports/diagnosis-catalog-release-repository.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

type Row = {
  id: string;
  tenant_id: string;
  clinic_id: string;
  source_sha256: string;
  preview_sha256: string;
  dataset_version: string;
  preview: DiagnosisCatalogPreview;
  review_status: "DRAFT" | "APPROVED" | "REJECTED";
  version: number;
  imported_by: string;
  imported_at: Date;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  source_use_receipt: SourceUseReceipt | null;
};
function release(row: Row): DiagnosisCatalogRelease {
  return {
    id: row.id,
    scope: { tenantId: row.tenant_id, clinicId: row.clinic_id },
    sourceSha256: row.source_sha256,
    previewSha256: row.preview_sha256,
    datasetVersion: row.dataset_version,
    sourceRows: row.preview.entries.length,
    status: "STAGED",
    reviewStatus: row.review_status,
    version: row.version,
    importedBy: row.imported_by,
    importedAt: row.imported_at.toISOString(),
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
    usableForFormalDiagnosis: false,
  };
}
function keyHash(operation: CatalogOperation): string {
  return createHash("sha256").update(operation.key).digest("hex");
}
function values(actor: CatalogActor): string[] {
  const scope = requestContextSchema.parse(actor.scope);
  z.string().min(1).max(128).parse(actor.id);
  z.enum(["DOCTOR", "CLINIC_ADMIN"]).parse(actor.role);
  z.string().min(1).max(128).parse(actor.correlationId);
  return [scope.tenantId, scope.clinicId];
}
export class PostgresDiagnosisCatalogReleaseRepository implements DiagnosisCatalogReleaseRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}
  private async prior(
    sql: SqlExecutor,
    operation: CatalogOperation,
  ): Promise<CatalogOperationResult | undefined> {
    const result = await sql.query<{
      actor_id: string;
      fingerprint: string;
      result: CatalogOperationResult;
    }>(
      `SELECT actor_id, fingerprint, result FROM scoped_diagnosis_catalog_audit
       WHERE tenant_id=$1 AND clinic_id=$2 AND operation_key_hash=$3`,
      [...values(operation), keyHash(operation)],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    if (
      row.actor_id !== operation.id ||
      row.fingerprint !== operation.fingerprint
    )
      throw new AppError(
        409,
        "DIAGNOSIS_IDEMPOTENCY_CONFLICT",
        "此操作编号已用于其他请求。",
      );
    return { ...row.result, replayed: true };
  }
  async findOperation(operation: CatalogOperation) {
    try {
      return await this.prior(this.database, operation);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw this.unavailable();
    }
  }
  private unavailable() {
    return new AppError(
      503,
      "DIAGNOSIS_CATALOG_UNAVAILABLE",
      "诊断目录或审计暂不可用。",
      true,
    );
  }
  private async audit(
    sql: SqlExecutor,
    actor: CatalogActor,
    action: string,
    id: string | null,
    result: unknown,
    operation?: CatalogOperation,
  ) {
    await sql.query(
      `INSERT INTO scoped_diagnosis_catalog_audit
      (tenant_id,clinic_id,id,actor_id,actor_role,action,release_id,correlation_id,operation_key_hash,fingerprint,result)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
      [
        ...values(actor),
        randomUUID(),
        actor.id,
        actor.role,
        action,
        id,
        actor.correlationId,
        operation ? keyHash(operation) : null,
        operation?.fingerprint ?? null,
        JSON.stringify(result),
      ],
    );
  }
  private async mutate(
    operation: CatalogOperation,
    work: (sql: SqlExecutor) => Promise<CatalogOperationResult>,
  ) {
    try {
      return await this.database.transaction(async (sql) => {
        await sql.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [JSON.stringify([...values(operation), keyHash(operation)])],
        );
        const prior = await this.prior(sql, operation);
        return prior ?? (await work(sql));
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        try {
          const prior = await this.prior(this.database, operation);
          if (prior) return prior;
        } catch {
          /* Outcome is still unknown. */
        }
        throw new AppError(
          503,
          "DIAGNOSIS_COMMIT_OUTCOME_UNKNOWN",
          "提交结果待核对，请保留原操作编号重试。",
          true,
        );
      }
      if (error instanceof AppError) throw error;
      throw this.unavailable();
    }
  }
  async stage(operation: CatalogOperation, input: DiagnosisCatalogPreview) {
    const checked = validateDiagnosisCatalogPreview(input);
    if (
      !checked.ok ||
      checked.preview.generatedBy !==
        "services/integration/src/scripts/preview-nhc-2022-catalog.ts"
    )
      throw new AppError(
        422,
        "DIAGNOSIS_SOURCE_INVALID",
        "目录预览不符合固定原件。",
      );
    const preview = checked.preview;
    return this.mutate(operation, async (sql) => {
      // Serialize distinct keys importing the same source, independently in each clinic.
      await sql.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        JSON.stringify([...values(operation), preview.source.sourceSha256]),
      ]);
      const existing = await sql.query(
        "SELECT id FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2 AND source_sha256=$3",
        [...values(operation), preview.source.sourceSha256],
      );
      if (existing.rows.length)
        throw new AppError(
          409,
          "DIAGNOSIS_SOURCE_ALREADY_STAGED",
          "本诊所已暂存此原件，请查看既有版本。",
        );
      const inserted = await sql.query<Row>(
        `INSERT INTO scoped_diagnosis_catalog_releases
        (tenant_id,clinic_id,id,source_sha256,preview_sha256,dataset_version,preview,imported_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING *`,
        [
          ...values(operation),
          randomUUID(),
          preview.source.sourceSha256,
          preview.contentSha256,
          preview.source.datasetVersion,
          JSON.stringify(preview),
          operation.id,
        ],
      );
      const result = { release: release(inserted.rows[0]!), replayed: false };
      await this.audit(
        sql,
        operation,
        "STAGE",
        result.release.id,
        result,
        operation,
      );
      return result;
    });
  }
  async list(actor: CatalogActor) {
    try {
      return await this.database.transaction(async (sql) => {
        const rows = await sql.query<Row>(
          `SELECT * FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2 ORDER BY imported_at DESC, id LIMIT 100`,
          values(actor),
        );
        const releases = rows.rows.map(release);
        await this.audit(sql, actor, "LIST", null, {
          releaseIds: releases.map((r) => r.id),
        });
        return releases;
      });
    } catch {
      throw this.unavailable();
    }
  }
  private async load(
    sql: SqlExecutor,
    actor: CatalogActor,
    id: string,
    lock = false,
  ) {
    z.uuid().parse(id);
    const rows = await sql.query<Row>(
      `SELECT * FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3 ${lock ? "FOR UPDATE" : ""}`,
      [...values(actor), id],
    );
    const row = rows.rows[0];
    if (!row)
      throw new AppError(
        404,
        "DIAGNOSIS_CATALOG_NOT_FOUND",
        "未找到此诊所的目录版本。",
      );
    const checked = validateDiagnosisCatalogPreview(row.preview);
    if (
      !checked.ok ||
      checked.preview.source.sourceSha256 !== row.source_sha256 ||
      checked.preview.contentSha256 !== row.preview_sha256 ||
      checked.preview.source.datasetVersion !== row.dataset_version
    )
      throw new AppError(
        503,
        "DIAGNOSIS_CATALOG_INTEGRITY_FAILED",
        "目录内容校验失败。",
      );
    return row;
  }
  async read(actor: CatalogActor, id: string) {
    try {
      return await this.database.transaction(async (sql) => {
        const row = await this.load(sql, actor, id);
        await this.audit(sql, actor, "READ_PREVIEW", id, {
          previewSha256: row.preview_sha256,
        });
        return {
          release: release(row),
          preview: row.preview,
          sourceUseReceipt: row.source_use_receipt,
        };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw this.unavailable();
    }
  }
  async review(
    operation: CatalogOperation,
    id: string,
    input: CatalogReview,
    sourceUse: SourceUseReceipt | null,
  ) {
    const review = catalogReviewSchema.parse(input);
    if (operation.role !== "DOCTOR")
      throw new AppError(
        403,
        "DIAGNOSIS_CATALOG_FORBIDDEN",
        "目录审核须由医师执行。",
      );
    return this.mutate(operation, async (sql) => {
      const row = await this.load(sql, operation, id, true);
      if (
        row.review_status !== "DRAFT" ||
        row.version !== review.expectedVersion
      )
        throw new AppError(
          409,
          "DIAGNOSIS_REVIEW_CONFLICT",
          "版本已变更或已审核，请重新查看。",
        );
      const receipt =
        review.decision === "APPROVE"
          ? validateSourceUseReceipt(
              sourceUse,
              operation.scope,
              row.preview,
              new Date(),
            )
          : null;
      if (review.decision === "APPROVE" && !receipt)
        throw new AppError(
          409,
          "DIAGNOSIS_SOURCE_USE_REQUIRED",
          "此目录缺少有效使用依据。",
        );
      const updated = await sql.query<Row>(
        `UPDATE scoped_diagnosis_catalog_releases SET review_status=$4,
        version=version+1,reviewed_by=$5,reviewed_at=clock_timestamp(),review_reason=$6,source_use_receipt=$7::jsonb
        WHERE tenant_id=$1 AND clinic_id=$2 AND id=$3 RETURNING *`,
        [
          ...values(operation),
          id,
          review.decision === "APPROVE" ? "APPROVED" : "REJECTED",
          operation.id,
          review.reason,
          receipt ? JSON.stringify(receipt) : null,
        ],
      );
      const result = { release: release(updated.rows[0]!), replayed: false };
      await this.audit(
        sql,
        operation,
        "REVIEW",
        id,
        {
          ...result,
          previousVersion: row.version,
          sourceUseReceiptId: receipt?.id ?? null,
        },
        operation,
      );
      return result;
    });
  }
}
