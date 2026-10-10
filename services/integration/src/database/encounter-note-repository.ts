import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  EncounterNoteDraft,
  EncounterNoteRevision,
  NoteCorrectionInput,
  NoteCorrectionReasonCode,
  NoteDraftInput,
} from "../domain/clinical-note.js";
import type { EncounterDraftSummary } from "../domain/doctor-workspace.js";
import { AppError } from "../errors.js";
import type {
  ConfirmEncounterNoteInput,
  ConfirmEncounterNoteResult,
  CorrectEncounterNoteInput,
  CorrectEncounterNoteResult,
  EncounterNoteRepository,
  FindEncounterDraftSummariesInput,
  FindEncounterNoteDraftInput,
  FindEncounterNoteRevisionsInput,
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
  formal_state?: "DRAFT" | "CLINICIAN_CONFIRMED" | "ENTERED_IN_ERROR";
  current_revision_no?: number | null;
  version: number;
  author_id: string;
  scribe_sources?: NonNullable<NoteDraftInput["scribeSources"]>;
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
  formal_state,
  current_revision_no,
  version,
  author_id,
  subjective,
  objective,
  assessment,
  plan,
  content_hash,
  idempotency_key_hash,
  last_correlation_id,
  scribe_sources,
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
      ...(draft.scribeSources?.length
        ? { scribeSources: draft.scribeSources }
        : {}),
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
  const isConfirmed = row.formal_state === "CLINICIAN_CONFIRMED";
  const isEnteredInError = row.formal_state === "ENTERED_IN_ERROR";
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: "draft",
    reviewState: "not_submitted",
    formalState: isEnteredInError
      ? "entered_in_error"
      : isConfirmed
        ? "confirmed"
        : "blocked",
    ...((isConfirmed || isEnteredInError) &&
    row.current_revision_no !== null &&
    row.current_revision_no !== undefined
      ? { confirmation: { currentRevisionNo: row.current_revision_no } }
      : {}),
    version: row.version,
    authorId: row.author_id,
    provenance: {
      sourceType: "manual",
      authorId: row.author_id,
      contentHash: row.content_hash,
      updatedAt: row.updated_at.toISOString(),
    },
    updatedAt: row.updated_at.toISOString(),
    ...(row.scribe_sources?.length
      ? { scribeSources: row.scribe_sources }
      : {}),
    ...(row.subjective ? { subjective: row.subjective } : {}),
    ...(row.objective ? { objective: row.objective } : {}),
    ...(row.assessment ? { assessment: row.assessment } : {}),
    ...(row.plan ? { plan: row.plan } : {}),
  };
}

export class SqlTransactionCommitUnknownError extends Error {
  readonly code = "SQL_COMMIT_OUTCOME_UNKNOWN" as const;

  constructor(cause?: unknown) {
    super("数据库提交结果无法确认。", { cause });
    this.name = "SqlTransactionCommitUnknownError";
  }
}

export class PostgresSqlDatabase implements TransactionalSqlExecutor {
  constructor(private readonly pool: Pool) {}

  async query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }> {
    const result = await this.pool.query(text, [...values]);
    return result as unknown as { rows: Row[] };
  }

  async transaction<T>(
    work: (transaction: SqlExecutor) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    let began = false;
    let commitAttempted = false;
    try {
      await client.query("BEGIN");
      began = true;
      const transaction: SqlExecutor = {
        query: async <Row>(text: string, values: readonly unknown[]) => {
          const result = await client.query(text, [...values]);
          return result as unknown as { rows: Row[] };
        },
      };
      const result = await work(transaction);
      commitAttempted = true;
      await client.query("COMMIT");
      return result;
    } catch (error) {
      if (commitAttempted) {
        throw new SqlTransactionCommitUnknownError(error);
      }
      if (began) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Keep the original in-transaction error.
        }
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

  async findDraftSummaries(
    input: FindEncounterDraftSummariesInput,
  ): Promise<EncounterDraftSummary[]> {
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
    return this.database.transaction((transaction) =>
      this.saveDraftInTransaction(transaction, input),
    );
  }

  /**
   * Reuses the exact Note Draft validation, optimistic concurrency and audit
   * behavior inside a caller-owned transaction. It never starts or commits a
   * transaction itself, so the atomic AI Apply use case can roll all writes
   * back together.
   */
  async saveDraftInTransaction(
    transaction: SqlExecutor,
    input: SaveEncounterNoteDraftInput,
  ): Promise<EncounterNoteDraft> {
    const idempotencyKeyHash = idempotencyHash(input);
    const requestedContentHash = contentHash(input.draft);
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
    if (existingRow && existingRow.formal_state !== "DRAFT") {
      throw new AppError(
        409,
        "NOTE_ALREADY_CONFIRMED",
        "病历已处于正式确认或作废状态，禁止通过草稿保存路径修改。请通过 /note-corrections 提交修订。",
        false,
      );
    }
    if (input.draft.scribeSources?.length) {
      const keys = input.draft.scribeSources.map((s) => JSON.stringify(s));
      if (
        new Set(keys).size !== keys.length ||
        input.draft.scribeSources.some((s) =>
          existingRow?.scribe_sources?.some(
            (old) =>
              old.sessionId === s.sessionId &&
              old.draftId === s.draftId &&
              old.version === s.version,
          ),
        )
      )
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_ALREADY_ADOPTED",
          "这段提炼已采纳，请刷新核对已有病历。",
          false,
        );
      const valid = await transaction.query<{ id: string }>(
        `SELECT d.id FROM clinical_scribe_working_note_draft d JOIN clinical_scribe_session s ON s.id=d.session_id AND s.tenant_id=d.tenant_id AND s.clinic_id=d.clinic_id
        JOIN jsonb_to_recordset($4::jsonb) AS requested("sessionId" uuid, "draftId" uuid, version integer) ON requested."sessionId"=d.session_id AND requested."draftId"=d.id AND requested.version=d.version
        WHERE d.tenant_id=$1 AND d.clinic_id=$2 AND d.encounter_id=$3 AND s.encounter_id=$3 AND s.patient_id=$5 AND s.status = 'STOPPED' FOR SHARE OF s,d`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          JSON.stringify(input.draft.scribeSources),
          input.patientId,
        ],
      );
      if (valid.rows.length !== keys.length)
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_SOURCE_INVALID",
          "提炼来源已变化或不属于当前接诊，请重新核对。",
          false,
        );
    }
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
  }

  /**
   * ACI-0115 R1：医生显式确认动作。草稿校验 -> 锁定草稿 ->
   * 状态校验 -> 生成 revision 0 快照行 -> 更新草稿为已确认状态。
   * 幂等重试安全；非医生/无医师资质由前置授权拦截。
   */
  async confirmNote(
    input: ConfirmEncounterNoteInput,
  ): Promise<ConfirmEncounterNoteResult> {
    return this.database.transaction(async (transaction) => {
      const idempotencyKeyHash = hash(
        [
          "encounter-note-confirm",
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.idempotencyKey,
        ].join(":"),
      );

      const replay = await transaction.query<NoteRevisionRow>(
        `SELECT ${REVISION_COLUMNS}
         FROM encounter_note_revision
         WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (
          replayRow.encounter_id !== input.encounterId ||
          replayRow.patient_id !== input.patientId ||
          replayRow.confirmed_by !== input.actorId
        ) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于其他病历或确认人。",
            false,
          );
        }
        const note = await this.lockDraftRow(transaction, input);
        return {
          revision: toRevision(replayRow),
          note: toDraft(note),
          replayed: true,
        };
      }

      const note = await this.lockDraftRow(transaction, input);
      if (note.formal_state === "ENTERED_IN_ERROR") {
        throw new AppError(
          409,
          "NOTE_ALREADY_VOIDED",
          "病历已被标记为误录作废（ENTERED_IN_ERROR），严禁确认。",
          false,
        );
      }
      if (note.formal_state === "CLINICIAN_CONFIRMED") {
        throw new AppError(
          409,
          "NOTE_ALREADY_CONFIRMED",
          "病历已处于确认状态，不能重复确认；修改请使用补正端点。",
          false,
        );
      }

      const revisionRow = await transaction.query<NoteRevisionRow>(
        `INSERT INTO encounter_note_revision (
          id, tenant_id, clinic_id, encounter_id, patient_id, note_id,
          revision_no, predecessor_revision_id, subjective, objective,
          assessment, plan, content_hash, reason_code, reason_detail,
          confirmed_by, idempotency_key_hash, correlation_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
          $14, $15, $16, $17, $18)
        RETURNING ${REVISION_COLUMNS}`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
          note.id,
          0,
          null,
          note.subjective,
          note.objective,
          note.assessment,
          note.plan,
          note.content_hash,
          null,
          null,
          input.actorId,
          idempotencyKeyHash,
          input.correlationId,
        ],
      );
      const revision = revisionRow.rows[0];
      if (!revision)
        throw new Error("Note confirmation insert returned no row");

      const updated = await transaction.query<EncounterNoteRow>(
        `UPDATE encounter_note_draft
         SET formal_state = 'CLINICIAN_CONFIRMED', current_revision_no = 0,
             updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
         RETURNING ${RETURNING_COLUMNS}`,
        [input.context.tenantId, input.context.clinicId, input.encounterId],
      );
      const updatedRow = updated.rows[0];
      if (!updatedRow)
        throw new Error("Note confirmation update returned no row");

      await transaction.query(
        `INSERT INTO clinical_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id, note_id,
          note_version, correlation_id, idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "ENCOUNTER_NOTE_CONFIRMED",
          input.actorId,
          input.encounterId,
          note.id,
          note.version,
          input.correlationId,
          idempotencyKeyHash,
          note.content_hash,
        ],
      );

      return {
        revision: toRevision(revision),
        note: toDraft(updatedRow),
        replayed: false,
      };
    });
  }

  /**
   * ACI-0115 R2-R5：对已确认病历追加补正修订。原稿与历史修订不可变，
   * 仅追加新修订并前移 current_revision_no；expectedRevisionNo 提供乐观并发控制。
   */
  async correctNote(
    input: CorrectEncounterNoteInput,
  ): Promise<CorrectEncounterNoteResult> {
    return this.database.transaction(async (transaction) => {
      const idempotencyKeyHash = hash(
        [
          "encounter-note-correct",
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.idempotencyKey,
        ].join(":"),
      );

      const replay = await transaction.query<NoteRevisionRow>(
        `SELECT ${REVISION_COLUMNS}
         FROM encounter_note_revision
         WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (
          replayRow.content_hash !== correctionContentHash(input.correction)
        ) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同病历内容。",
            false,
          );
        }
        const note = await this.lockDraftRow(transaction, input);
        return {
          revision: toRevision(replayRow),
          note: toDraft(note),
          replayed: true,
        };
      }

      const note = await this.lockDraftRow(transaction, input);
      if (note.formal_state === "ENTERED_IN_ERROR") {
        throw new AppError(
          409,
          "NOTE_ALREADY_VOIDED",
          "病历已被标记为误录作废（ENTERED_IN_ERROR），严禁再次修改或补正。",
          false,
        );
      }
      if (
        note.formal_state !== "CLINICIAN_CONFIRMED" ||
        note.current_revision_no === null ||
        note.current_revision_no === undefined
      ) {
        throw new AppError(
          409,
          "NOTE_NOT_CONFIRMED",
          "仅已确认病历可以补正；请先完成医生确认动作。",
          false,
        );
      }
      if (input.correction.expectedRevisionNo !== note.current_revision_no) {
        throw new AppError(
          409,
          "NOTE_VERSION_CONFLICT",
          "病历已被他人补正，请刷新修订链后重试。",
          false,
        );
      }

      const predecessor = await transaction.query<NoteRevisionRow>(
        `SELECT ${REVISION_COLUMNS}
         FROM encounter_note_revision
         WHERE tenant_id = $1 AND clinic_id = $2 AND note_id = $3
           AND revision_no = $4
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          note.id,
          note.current_revision_no,
        ],
      );
      const predecessorRow = predecessor.rows[0];
      if (!predecessorRow)
        throw new Error("Current note revision not found for correction");

      const requestedContentHash = correctionContentHash(input.correction);
      const nextRevisionNo = note.current_revision_no + 1;
      const revisionRow = await transaction.query<NoteRevisionRow>(
        `INSERT INTO encounter_note_revision (
          id, tenant_id, clinic_id, encounter_id, patient_id, note_id,
          revision_no, predecessor_revision_id, subjective, objective,
          assessment, plan, content_hash, reason_code, reason_detail,
          confirmed_by, idempotency_key_hash, correlation_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
          $14, $15, $16, $17, $18)
        RETURNING ${REVISION_COLUMNS}`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
          note.id,
          nextRevisionNo,
          predecessorRow.id,
          input.correction.subjective ?? null,
          input.correction.objective ?? null,
          input.correction.assessment ?? null,
          input.correction.plan ?? null,
          requestedContentHash,
          input.correction.reasonCode,
          input.correction.reasonDetail ?? null,
          input.actorId,
          idempotencyKeyHash,
          input.correlationId,
        ],
      );
      const revision = revisionRow.rows[0];
      if (!revision) throw new Error("Note correction insert returned no row");

      const nextFormalState =
        input.correction.reasonCode === "ENTERED_IN_ERROR"
          ? "ENTERED_IN_ERROR"
          : "CLINICIAN_CONFIRMED";

      // 草稿行承载当前有效内容（R6 当前版本语义）；修订链保留全部历史。
      const updated = await transaction.query<EncounterNoteRow>(
        `UPDATE encounter_note_draft
         SET formal_state = $1, current_revision_no = $2,
             version = version + 1,
             subjective = $3, objective = $4, assessment = $5, plan = $6,
             content_hash = $7, updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $8 AND clinic_id = $9 AND encounter_id = $10
         RETURNING ${RETURNING_COLUMNS}`,
        [
          nextFormalState,
          nextRevisionNo,
          input.correction.subjective ?? null,
          input.correction.objective ?? null,
          input.correction.assessment ?? null,
          input.correction.plan ?? null,
          requestedContentHash,
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
        ],
      );
      const updatedRow = updated.rows[0];
      if (!updatedRow)
        throw new Error("Note correction update returned no row");

      await transaction.query(
        `INSERT INTO clinical_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id, note_id,
          note_version, correlation_id, idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "ENCOUNTER_NOTE_CORRECTED",
          input.actorId,
          input.encounterId,
          note.id,
          updatedRow.version,
          input.correlationId,
          idempotencyKeyHash,
          requestedContentHash,
        ],
      );

      return {
        revision: toRevision(revision),
        note: toDraft(updatedRow),
        replayed: false,
      };
    });
  }

  /** ACI-0115 R6：按修订号升序返回原稿与全部补正修订。 */
  async listRevisions(
    input: FindEncounterNoteRevisionsInput,
  ): Promise<EncounterNoteRevision[]> {
    const result = await this.database.query<NoteRevisionRow>(
      `SELECT ${REVISION_COLUMNS}
       FROM encounter_note_revision
       WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
         AND patient_id = $4
       ORDER BY revision_no ASC`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
      ],
    );
    return result.rows.map(toRevision);
  }

  private async lockDraftRow(
    transaction: SqlExecutor,
    input: ConfirmEncounterNoteInput | CorrectEncounterNoteInput,
  ): Promise<EncounterNoteRow> {
    const result = await transaction.query<EncounterNoteRow>(
      `SELECT ${RETURNING_COLUMNS}
       FROM encounter_note_draft
       WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
       FOR UPDATE`,
      [input.context.tenantId, input.context.clinicId, input.encounterId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(404, "NOTE_NOT_FOUND", "未找到当前病历。", false);
    }
    return row;
  }

  private async createDraft(
    transaction: SqlExecutor,
    input: SaveEncounterNoteDraftInput,
    requestedContentHash: string,
    idempotencyKeyHash: string,
  ): Promise<EncounterNoteDraft> {
    const result = await transaction.query<EncounterNoteRow>(
      `INSERT INTO encounter_note_draft (
        id, tenant_id, clinic_id, encounter_id, patient_id, status, version,
        author_id, subjective, objective, assessment, plan, content_hash,
        idempotency_key_hash, last_correlation_id, scribe_sources
      ) VALUES ($1, $2, $3, $4, $5, 'draft', 1, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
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
        JSON.stringify(input.draft.scribeSources ?? []),
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Draft insert returned no row");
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
           last_correlation_id = $8, scribe_sources = scribe_sources || $13::jsonb, updated_at = CURRENT_TIMESTAMP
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
        JSON.stringify(input.draft.scribeSources ?? []),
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

interface NoteRevisionRow {
  id: string;
  note_id: string;
  encounter_id: string;
  patient_id: string;
  revision_no: number;
  predecessor_revision_id: string | null;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  content_hash: string;
  reason_code: NoteCorrectionReasonCode | null;
  reason_detail: string | null;
  confirmed_by: string;
  created_at: Date;
}

const REVISION_COLUMNS = `
  id,
  note_id,
  encounter_id,
  patient_id,
  revision_no,
  predecessor_revision_id,
  subjective,
  objective,
  assessment,
  plan,
  content_hash,
  reason_code,
  reason_detail,
  confirmed_by,
  created_at`;

function toRevision(row: NoteRevisionRow): EncounterNoteRevision {
  return {
    id: row.id,
    noteId: row.note_id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    revisionNo: row.revision_no,
    ...(row.predecessor_revision_id
      ? { predecessorRevisionId: row.predecessor_revision_id }
      : {}),
    ...(row.subjective ? { subjective: row.subjective } : {}),
    ...(row.objective ? { objective: row.objective } : {}),
    ...(row.assessment ? { assessment: row.assessment } : {}),
    ...(row.plan ? { plan: row.plan } : {}),
    contentHash: row.content_hash,
    ...(row.reason_code ? { reasonCode: row.reason_code } : {}),
    ...(row.reason_detail ? { reasonDetail: row.reason_detail } : {}),
    confirmedBy: row.confirmed_by,
    createdAt: row.created_at.toISOString(),
  };
}

function correctionContentHash(correction: NoteCorrectionInput): string {
  return hash(
    JSON.stringify({
      subjective: correction.subjective ?? null,
      objective: correction.objective ?? null,
      assessment: correction.assessment ?? null,
      plan: correction.plan ?? null,
    }),
  );
}
