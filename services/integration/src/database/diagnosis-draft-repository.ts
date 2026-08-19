import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../errors.js";
import type {
  DiagnosisDraft,
  DiagnosisDraftInput,
} from "../domain/diagnosis-draft.js";
import type {
  DiagnosisDraftRepository,
  FindDiagnosisDraftInput,
  SaveDiagnosisDraftInput,
} from "../ports/diagnosis-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface DiagnosisDraftRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  status: "draft";
  version: number;
  author_id: string;
  display: string;
  code: string | null;
  coding_system: string | null;
  comment: string | null;
  content_hash: string;
  idempotency_key_hash: string;
  last_correlation_id: string;
  created_at: Date;
  updated_at: Date;
}

const RETURNING_COLUMNS = `
  id,
  encounter_id,
  patient_id,
  status,
  version,
  author_id,
  display,
  code,
  coding_system,
  comment,
  content_hash,
  idempotency_key_hash,
  last_correlation_id,
  created_at,
  updated_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function contentHash(draft: DiagnosisDraftInput): string {
  return hash(
    JSON.stringify({
      display: draft.display,
      code: draft.code ?? null,
      codingSystem: draft.codingSystem ?? null,
      comment: draft.comment ?? null,
    }),
  );
}

function idempotencyHash(input: SaveDiagnosisDraftInput): string {
  return hash(
    [
      "diagnosis-draft",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.idempotencyKey,
    ].join(":"),
  );
}

function readAuditHash(input: FindDiagnosisDraftInput): string {
  return hash(
    [
      "diagnosis-draft-view",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.actorId,
      input.correlationId,
    ].join(":"),
  );
}

function toDraft(row: DiagnosisDraftRow): DiagnosisDraft {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: "draft",
    version: row.version,
    authorId: row.author_id,
    display: row.display,
    updatedAt: row.updated_at.toISOString(),
    ...(row.code ? { code: row.code } : {}),
    ...(row.coding_system ? { codingSystem: row.coding_system } : {}),
    ...(row.comment ? { comment: row.comment } : {}),
  };
}

/**
 * Persists only scoped working-layer diagnosis drafts. It never writes a FHIR Condition
 * or exposes a confirmed/final diagnosis state.
 */
export class PostgresDiagnosisDraftRepository implements DiagnosisDraftRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findDraft(
    input: FindDiagnosisDraftInput,
  ): Promise<DiagnosisDraft | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<DiagnosisDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM diagnosis_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND encounter_id = $3
           AND patient_id = $4`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
        ],
      );
      const row = result.rows[0];
      if (!row) return undefined;

      await transaction.query(
        `INSERT INTO diagnosis_draft_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id,
          diagnosis_draft_id, draft_version, correlation_id,
          idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "DIAGNOSIS_DRAFT_VIEWED",
          input.actorId,
          input.encounterId,
          row.id,
          row.version,
          input.correlationId,
          readAuditHash(input),
          row.content_hash,
        ],
      );

      return toDraft(row);
    });
  }

  async saveDraft(input: SaveDiagnosisDraftInput): Promise<DiagnosisDraft> {
    const requestedContentHash = contentHash(input.draft);
    const requestedIdempotencyHash = idempotencyHash(input);

    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<DiagnosisDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM diagnosis_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND idempotency_key_hash = $3
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          requestedIdempotencyHash,
        ],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (replayRow.content_hash !== requestedContentHash) {
          throw new AppError(
            409,
            "DIAGNOSIS_DRAFT_IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同诊断草稿内容。",
            false,
          );
        }
        return toDraft(replayRow);
      }

      const existing = await transaction.query<DiagnosisDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM diagnosis_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND encounter_id = $3
           AND patient_id = $4
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
        ],
      );
      const existingRow = existing.rows[0];
      const saved = existingRow
        ? await this.updateDraft(
            transaction,
            input,
            existingRow,
            requestedContentHash,
            requestedIdempotencyHash,
          )
        : await this.createDraft(
            transaction,
            input,
            requestedContentHash,
            requestedIdempotencyHash,
          );

      await transaction.query(
        `INSERT INTO diagnosis_draft_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id,
          diagnosis_draft_id, draft_version, correlation_id,
          idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "DIAGNOSIS_DRAFT_SAVED",
          input.authorId,
          input.encounterId,
          saved.id,
          saved.version,
          input.correlationId,
          requestedIdempotencyHash,
          requestedContentHash,
        ],
      );

      return saved;
    });
  }

  private async createDraft(
    transaction: SqlExecutor,
    input: SaveDiagnosisDraftInput,
    requestedContentHash: string,
    requestedIdempotencyHash: string,
  ): Promise<DiagnosisDraft> {
    if (input.draft.expectedVersion !== undefined) {
      throw new AppError(
        409,
        "DIAGNOSIS_DRAFT_VERSION_CONFLICT",
        "首次保存诊断草稿时不得携带既有版本号。",
        false,
      );
    }

    const result = await transaction.query<DiagnosisDraftRow>(
      `INSERT INTO diagnosis_draft (
        id, tenant_id, clinic_id, encounter_id, patient_id, status, version,
        author_id, display, code, coding_system, comment, content_hash,
        idempotency_key_hash, last_correlation_id
      ) VALUES ($1, $2, $3, $4, $5, 'draft', 1, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING ${RETURNING_COLUMNS}`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        input.authorId,
        input.draft.display,
        input.draft.code ?? null,
        input.draft.codingSystem ?? null,
        input.draft.comment ?? null,
        requestedContentHash,
        requestedIdempotencyHash,
        input.correlationId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Diagnosis draft insert returned no row");
    return toDraft(row);
  }

  private async updateDraft(
    transaction: SqlExecutor,
    input: SaveDiagnosisDraftInput,
    existing: DiagnosisDraftRow,
    requestedContentHash: string,
    requestedIdempotencyHash: string,
  ): Promise<DiagnosisDraft> {
    if (input.draft.expectedVersion === undefined) {
      throw new AppError(
        409,
        "DIAGNOSIS_DRAFT_VERSION_REQUIRED",
        "更新已有诊断草稿时必须携带当前版本号。",
        false,
      );
    }
    if (input.draft.expectedVersion !== existing.version) {
      throw new AppError(
        409,
        "DIAGNOSIS_DRAFT_VERSION_CONFLICT",
        "诊断草稿已被更新，请恢复最新版本后再保存。",
        false,
      );
    }

    const result = await transaction.query<DiagnosisDraftRow>(
      `UPDATE diagnosis_draft
       SET version = version + 1,
           author_id = $1,
           display = $2,
           code = $3,
           coding_system = $4,
           comment = $5,
           content_hash = $6,
           idempotency_key_hash = $7,
           last_correlation_id = $8,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $9
         AND clinic_id = $10
         AND encounter_id = $11
         AND patient_id = $12
         AND version = $13
       RETURNING ${RETURNING_COLUMNS}`,
      [
        input.authorId,
        input.draft.display,
        input.draft.code ?? null,
        input.draft.codingSystem ?? null,
        input.draft.comment ?? null,
        requestedContentHash,
        requestedIdempotencyHash,
        input.correlationId,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        input.draft.expectedVersion,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(
        409,
        "DIAGNOSIS_DRAFT_VERSION_CONFLICT",
        "诊断草稿已被更新，请恢复最新版本后再保存。",
        false,
      );
    }
    return toDraft(row);
  }
}
