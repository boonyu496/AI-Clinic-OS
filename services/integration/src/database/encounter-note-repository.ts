import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

import type {
  EncounterNoteDraft,
  NoteDraftInput,
} from "../domain/clinical-note.js";
import { AppError } from "../errors.js";
import {
  currentRequestTrace,
  emitOperationalLog,
  type OperationalLogger,
} from "../observability/operational-logger.js";

import type {
  EncounterNoteRepository,
  FindEncounterDraftSummariesInput,
  FindEncounterNoteDraftInput,
  SaveEncounterNoteDraftInput,
} from "../ports/encounter-note-repository.js";

export interface SqlExecutor {
  query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

export interface TransactionalSqlExecutor extends SqlExecutor {
  transaction<T>(work: (transaction: SqlExecutor) => Promise<T>): Promise<T>;
}

interface EncounterNoteRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  status: "draft";
  version: number;
  author_id: string;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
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
  subjective,
  objective,
  assessment,
  plan,
  content_hash,
  idempotency_key_hash,
  last_correlation_id,
  created_at,
  updated_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function contentHash(draft: NoteDraftInput): string {
  return hash(
    JSON.stringify({
      subjective: draft.subjective ?? null,
      objective: draft.objective ?? null,
      assessment: draft.assessment ?? null,
      plan: draft.plan ?? null,
    }),
  );
}

function idempotencyHash(input: SaveEncounterNoteDraftInput): string {
  return hash(
    [
      "encounter-note-draft",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.idempotencyKey,
    ].join(":"),
  );
}

function readAuditHash(input: FindEncounterNoteDraftInput): string {
  return hash(
    [
      "encounter-note-draft-view",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.actorId,
      input.correlationId,
    ].join(":"),
  );
}

function toDraft(row: EncounterNoteRow): EncounterNoteDraft {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: "draft",
    version: row.version,
    authorId: row.author_id,
    updatedAt: row.updated_at.toISOString(),
    ...(row.subjective ? { subjective: row.subjective } : {}),
    ...(row.objective ? { objective: row.objective } : {}),
    ...(row.assessment ? { assessment: row.assessment } : {}),
    ...(row.plan ? { plan: row.plan } : {}),
  };
}

export class PostgresSqlDatabase implements TransactionalSqlExecutor {
  private logger: OperationalLogger | undefined;
  private readonly failureCorrelationIds = new Set<string>();

  constructor(
    private readonly pool: Pool,
    logger?: OperationalLogger,
  ) {
    this.logger = logger;
  }

  setOperationalLogger(logger: OperationalLogger): void {
    this.logger = logger;
  }

  private databaseFailure(
    operation: "connect" | "query" | "transaction",
    errorCode = "DATABASE_OPERATION_FAILED",
  ): void {
    const trace = currentRequestTrace();
    const correlationId = trace?.correlationId;
    if (correlationId && this.failureCorrelationIds.has(correlationId)) return;
    if (correlationId) {
      this.failureCorrelationIds.add(correlationId);
      queueMicrotask(() => this.failureCorrelationIds.delete(correlationId));
    }
    if (!this.logger) return;
    emitOperationalLog(this.logger, "error", "database.operation.failed", {
      service: "clinic-integration",
      environment: process.env.NODE_ENV ?? "development",
      operation,
      error_code: errorCode,
      ...(trace
        ? {
            correlation_id: trace.correlationId,
            request_id: trace.correlationId,
            method: trace.method,
            route: trace.route,
            ...(trace.tenantId ? { tenant_id: trace.tenantId } : {}),
            ...(trace.clinicId ? { clinic_id: trace.clinicId } : {}),
          }
        : {}),
    });
  }

  async query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }> {
    try {
      const result = await this.pool.query(text, [...values]);
      return result as unknown as { rows: Row[] };
    } catch (error) {
      this.databaseFailure("query", "DATABASE_UNAVAILABLE");
      throw new AppError(503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。", true, { cause: error });
    }
  }

  async transaction<T>(
    work: (transaction: SqlExecutor) => Promise<T>,
  ): Promise<T> {
    let client: PoolClient;
    try {
      client = await this.pool.connect();
    } catch (error) {
      this.databaseFailure("connect", "DATABASE_UNAVAILABLE");
      throw new AppError(503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。", true, { cause: error });
    }

    try {
      try {
        await client.query("BEGIN");
      } catch (error) {
        this.databaseFailure("transaction", "DATABASE_UNAVAILABLE");
        throw new AppError(503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。", true, { cause: error });
      }
      const transaction: SqlExecutor = {
        query: async <Row>(text: string, values: readonly unknown[]) => {
          try {
            const result = await client.query(text, [...values]);
            return result as unknown as { rows: Row[] };
          } catch (error) {
            this.databaseFailure("query", "DATABASE_UNAVAILABLE");
            throw new AppError(503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。", true, { cause: error });
          }
        },
      };
      const result = await work(transaction);
      try {
        await client.query("COMMIT");
      } catch (error) {
        this.databaseFailure("transaction", "DATABASE_UNAVAILABLE");
        throw new AppError(503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。", true, { cause: error });
      }
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        this.databaseFailure("transaction");
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

export class PostgresEncounterNoteRepository implements EncounterNoteRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findDraft(
    input: FindEncounterNoteDraftInput,
  ): Promise<EncounterNoteDraft | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<EncounterNoteRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM encounter_note_draft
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
        `INSERT INTO clinical_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id, note_id,
          note_version, correlation_id, idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "ENCOUNTER_NOTE_DRAFT_VIEWED",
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

  async findDraftSummaries(input: FindEncounterDraftSummariesInput): Promise<
    Array<{
      encounterId: string;
      status: "draft";
      updatedAt: string;
      version: number;
    }>
  > {
    if (input.encounterIds.length === 0) return [];

    const result = await this.database.query<
      Pick<
        EncounterNoteRow,
        "encounter_id" | "status" | "updated_at" | "version"
      >
    >(
      `SELECT encounter_id, status, updated_at, version
       FROM encounter_note_draft
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND patient_id = $3
         AND encounter_id = ANY($4::varchar[])`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.encounterIds,
      ],
    );

    return result.rows.map((row) => ({
      encounterId: row.encounter_id,
      status: "draft",
      updatedAt: row.updated_at.toISOString(),
      version: row.version,
    }));
  }

  async saveDraft(
    input: SaveEncounterNoteDraftInput,
  ): Promise<EncounterNoteDraft> {
    const idempotencyKeyHash = idempotencyHash(input);
    const requestedContentHash = contentHash(input.draft);

    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<EncounterNoteRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM encounter_note_draft
         WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (replayRow.content_hash !== requestedContentHash) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同病历内容。",
            false,
          );
        }
        return toDraft(replayRow);
      }

      const existing = await transaction.query<EncounterNoteRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM encounter_note_draft
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, input.encounterId],
      );
      const existingRow = existing.rows[0];
      const saved = existingRow
        ? await this.updateDraft(
            transaction,
            input,
            existingRow,
            requestedContentHash,
            idempotencyKeyHash,
          )
        : await this.createDraft(
            transaction,
            input,
            requestedContentHash,
            idempotencyKeyHash,
          );

      await transaction.query(
        `INSERT INTO clinical_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id, note_id,
          note_version, correlation_id, idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "ENCOUNTER_NOTE_DRAFT_SAVED",
          input.authorId,
          input.encounterId,
          saved.id,
          saved.version,
          input.correlationId,
          idempotencyKeyHash,
          requestedContentHash,
        ],
      );
      return saved;
    });
  }

  private async createDraft(
    transaction: SqlExecutor,
    input: SaveEncounterNoteDraftInput,
    requestedContentHash: string,
    idempotencyKeyHash: string,
  ): Promise<EncounterNoteDraft> {
    if (input.draft.expectedVersion !== undefined) {
      throw new AppError(
        409,
        "NOTE_VERSION_CONFLICT",
        "首次保存草稿时不得携带既有版本号。",
        false,
      );
    }
    const result = await transaction.query<EncounterNoteRow>(
      `INSERT INTO encounter_note_draft (
        id, tenant_id, clinic_id, encounter_id, patient_id, status, version,
        author_id, subjective, objective, assessment, plan, content_hash,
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
        input.draft.subjective ?? null,
        input.draft.objective ?? null,
        input.draft.assessment ?? null,
        input.draft.plan ?? null,
        requestedContentHash,
        idempotencyKeyHash,
        input.correlationId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Encounter note draft insert returned no row");
    return toDraft(row);
  }

  private async updateDraft(
    transaction: SqlExecutor,
    input: SaveEncounterNoteDraftInput,
    existing: EncounterNoteRow,
    requestedContentHash: string,
    idempotencyKeyHash: string,
  ): Promise<EncounterNoteDraft> {
    if (input.draft.expectedVersion === undefined) {
      throw new AppError(
        409,
        "NOTE_VERSION_REQUIRED",
        "更新已有草稿时必须携带当前版本号。",
        false,
      );
    }
    if (input.draft.expectedVersion !== existing.version) {
      throw new AppError(
        409,
        "NOTE_VERSION_CONFLICT",
        "病历草稿已被更新，请刷新后再保存。",
        false,
      );
    }
    const result = await transaction.query<EncounterNoteRow>(
      `UPDATE encounter_note_draft
       SET version = version + 1, author_id = $1, subjective = $2, objective = $3,
           assessment = $4, plan = $5, content_hash = $6, idempotency_key_hash = $7,
           last_correlation_id = $8, updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $9 AND clinic_id = $10 AND encounter_id = $11 AND version = $12
       RETURNING ${RETURNING_COLUMNS}`,
      [
        input.authorId,
        input.draft.subjective ?? null,
        input.draft.objective ?? null,
        input.draft.assessment ?? null,
        input.draft.plan ?? null,
        requestedContentHash,
        idempotencyKeyHash,
        input.correlationId,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.draft.expectedVersion,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(
        409,
        "NOTE_VERSION_CONFLICT",
        "病历草稿已被更新，请刷新后再保存。",
        false,
      );
    }
    return toDraft(row);
  }
}


