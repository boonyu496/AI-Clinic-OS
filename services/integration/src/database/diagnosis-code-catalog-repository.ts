import { randomUUID } from "node:crypto";
import {
  diagnosisCodeCatalogLicenseKind,
  rankDiagnosisCodeMatches,
  type DiagnosisCodeItem,
  type DiagnosisCodeRelease,
  type DiagnosisCodeReleaseStatus,
} from "../domain/diagnosis-code-catalog.js";
import { AppError } from "../errors.js";
import type {
  DiagnosisCodeCatalogRepository,
  DiagnosisCodeSearchView,
  ImportDiagnosisCodeReleaseInput,
} from "../ports/diagnosis-code-catalog-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface ReleaseRow {
  id: string;
  publisher: string;
  title: string;
  version_label: string;
  coding_system: string;
  coding_version: string;
  source_filename: string;
  content_sha256: string;
  row_count: number;
  status: DiagnosisCodeReleaseStatus;
  license_kind: typeof diagnosisCodeCatalogLicenseKind;
  imported_by: string;
  imported_at: Date | string;
  activated_by: string | null;
  activated_at: Date | string | null;
}

function asIso(value: Date | string | null): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.toISOString();
}

function mapRelease(row: ReleaseRow): DiagnosisCodeRelease {
  return {
    id: row.id,
    publisher: row.publisher,
    title: row.title,
    versionLabel: row.version_label,
    codingSystem: row.coding_system,
    codingVersion: row.coding_version,
    sourceFilename: row.source_filename,
    contentSha256: row.content_sha256,
    rowCount: row.row_count,
    status: row.status,
    licenseKind: row.license_kind,
    importedBy: row.imported_by,
    importedAt: asIso(row.imported_at) ?? "",
    activatedBy: row.activated_by,
    activatedAt: asIso(row.activated_at),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string }).code === "23505";
}

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/gu, "\\$&");
}

export class PostgresDiagnosisCodeCatalogRepository
  implements DiagnosisCodeCatalogRepository
{
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async importStaged(
    input: ImportDiagnosisCodeReleaseInput,
  ): Promise<DiagnosisCodeRelease> {
    try {
      return await this.database.transaction(async (transaction) => {
        const inserted = await transaction.query<ReleaseRow>(
          `INSERT INTO diagnosis_code_system_release (
             id, publisher, title, version_label, coding_system, coding_version,
             source_filename, content_sha256, row_count, status, license_kind,
             imported_by, imported_at
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,'STAGED',$10,$11,$12
           ) RETURNING *`,
          [
            input.id,
            input.publisher,
            input.title,
            input.versionLabel,
            input.codingSystem,
            input.codingVersion,
            input.sourceFilename,
            input.contentSha256,
            input.items.length,
            diagnosisCodeCatalogLicenseKind,
            input.importedBy,
            input.importedAt,
          ],
        );
        const release = inserted.rows[0];
        if (!release) {
          throw new AppError(
            503,
            "DIAGNOSIS_CODE_CATALOG_UNAVAILABLE",
            "诊断编码目录写入失败。",
            true,
          );
        }
        const batchSize = 500;
        for (let offset = 0; offset < input.items.length; offset += batchSize) {
          const batch = input.items.slice(offset, offset + batchSize);
          await transaction.query(
            `INSERT INTO diagnosis_code_item (release_id, code, display)
             SELECT $1, x.code, x.display
               FROM unnest($2::text[], $3::text[]) AS x(code, display)`,
            [
              input.id,
              batch.map((item) => item.code),
              batch.map((item) => item.display),
            ],
          );
        }
        await writeAudit(transaction, {
          eventType: "DIAGNOSIS_CODE_RELEASE_IMPORTED",
          releaseId: input.id,
          actorId: input.importedBy,
          correlationId: input.correlationId,
          contentSha256: input.contentSha256,
          rowCount: input.items.length,
        });
        return mapRelease(release);
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isUniqueViolation(error)) {
        throw new AppError(
          409,
          "DIAGNOSIS_CODE_RELEASE_DUPLICATE",
          "相同校验和的诊断编码包已经导入。",
          false,
        );
      }
      throw error;
    }
  }

  async listReleases(): Promise<DiagnosisCodeRelease[]> {
    const result = await this.database.query<ReleaseRow>(
      `SELECT * FROM diagnosis_code_system_release
        ORDER BY imported_at DESC`,
      [],
    );
    return result.rows.map(mapRelease);
  }

  async activate(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease> {
    try {
      return await this.database.transaction(async (transaction) => {
        const current = await readRelease(transaction, input.releaseId);
        if (current.status === "REVOKED") {
          throw new AppError(
            409,
            "DIAGNOSIS_CODE_RELEASE_REVOKED",
            "已废止的编码版本不能启用。",
            false,
          );
        }
        const superseded = await transaction.query<ReleaseRow>(
          `UPDATE diagnosis_code_system_release
              SET status = 'SUPERSEDED'
            WHERE status = 'ACTIVE' AND id <> $1
        RETURNING *`,
          [input.releaseId],
        );
        for (const row of superseded.rows) {
          await writeAudit(transaction, {
            eventType: "DIAGNOSIS_CODE_RELEASE_SUPERSEDED",
            releaseId: row.id,
            actorId: input.actorId,
            correlationId: input.correlationId,
            contentSha256: row.content_sha256,
            rowCount: row.row_count,
          });
        }
        const updated = await transaction.query<ReleaseRow>(
          `UPDATE diagnosis_code_system_release
              SET status = 'ACTIVE', activated_by = $2, activated_at = $3
            WHERE id = $1
        RETURNING *`,
          [input.releaseId, input.actorId, input.at],
        );
        const release = updated.rows[0];
        if (!release) {
          throw new AppError(
            404,
            "DIAGNOSIS_CODE_RELEASE_NOT_FOUND",
            "未找到该诊断编码版本。",
            false,
          );
        }
        await writeAudit(transaction, {
          eventType: "DIAGNOSIS_CODE_RELEASE_ACTIVATED",
          releaseId: release.id,
          actorId: input.actorId,
          correlationId: input.correlationId,
          contentSha256: release.content_sha256,
          rowCount: release.row_count,
        });
        return mapRelease(release);
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isUniqueViolation(error)) {
        throw new AppError(
          409,
          "DIAGNOSIS_CODE_RELEASE_CONFLICT",
          "已有启用中的诊断编码版本。",
          false,
        );
      }
      throw error;
    }
  }

  async revoke(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease> {
    return this.database.transaction(async (transaction) => {
      const updated = await transaction.query<ReleaseRow>(
        `UPDATE diagnosis_code_system_release
            SET status = 'REVOKED'
          WHERE id = $1
      RETURNING *`,
        [input.releaseId],
      );
      const release = updated.rows[0];
      if (!release) {
        throw new AppError(
          404,
          "DIAGNOSIS_CODE_RELEASE_NOT_FOUND",
          "未找到该诊断编码版本。",
          false,
        );
      }
      await writeAudit(transaction, {
        eventType: "DIAGNOSIS_CODE_RELEASE_REVOKED",
        releaseId: release.id,
        actorId: input.actorId,
        correlationId: input.correlationId,
        contentSha256: release.content_sha256,
        rowCount: release.row_count,
      });
      return mapRelease(release);
    });
  }

  async searchActive(
    query: string,
    limit = 20,
  ): Promise<DiagnosisCodeSearchView> {
    const release = await this.getActiveRelease();
    if (!release) {
      return { availability: "NOT_CONFIGURED", release: null, items: [] };
    }
    const pattern = `%${escapeIlike(query.trim())}%`;
    const found = await this.database.query<DiagnosisCodeItem>(
      `SELECT code, display
         FROM diagnosis_code_item
        WHERE release_id = $1
          AND (code ILIKE $2 ESCAPE '\\' OR display ILIKE $2 ESCAPE '\\')
        LIMIT 200`,
      [release.id, pattern],
    );
    return {
      availability: "READY",
      release,
      items: rankDiagnosisCodeMatches(found.rows, query, limit),
    };
  }

  async getActiveRelease(): Promise<DiagnosisCodeRelease | null> {
    const active = await this.database.query<ReleaseRow>(
      `SELECT * FROM diagnosis_code_system_release WHERE status = 'ACTIVE' LIMIT 1`,
      [],
    );
    const release = active.rows[0];
    return release ? mapRelease(release) : null;
  }
}

async function readRelease(
  database: SqlExecutor,
  releaseId: string,
): Promise<ReleaseRow> {
  const result = await database.query<ReleaseRow>(
    `SELECT * FROM diagnosis_code_system_release WHERE id = $1`,
    [releaseId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(
      404,
      "DIAGNOSIS_CODE_RELEASE_NOT_FOUND",
      "未找到该诊断编码版本。",
      false,
    );
  }
  return row;
}

async function writeAudit(
  database: SqlExecutor,
  input: {
    eventType: string;
    releaseId: string;
    actorId: string;
    correlationId: string;
    contentSha256: string;
    rowCount: number;
  },
): Promise<void> {
  await database.query(
    `INSERT INTO diagnosis_code_system_release_audit (
       id, event_type, release_id, actor_id, actor_role, correlation_id,
       content_sha256, row_count
     ) VALUES ($1,$2,$3,$4,'PLATFORM_ADMIN',$5,$6,$7)`,
    [
      randomUUID(),
      input.eventType,
      input.releaseId,
      input.actorId,
      input.correlationId,
      input.contentSha256,
      input.rowCount,
    ],
  );
}
