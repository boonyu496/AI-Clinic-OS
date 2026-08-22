import { createHash, randomUUID } from "node:crypto";
import type {
  AiDraft,
  AiDraftCandidate,
  AiReviewEvent,
  AiRun,
} from "../domain/ai-draft.js";
import { AppError } from "../errors.js";
import type {
  AiDraftRepository,
  AtomicApplyReviewedAiDraftInput,
  AtomicApplyReviewedAiDraftPort,
  AtomicApplyReviewedAiDraftResult,
  CompleteAiRunInput,
  CreateAiRunInput,
  FailAiRunInput,
  FindAiDraftInput,
  FindLatestPendingAiDraftInput,
  RecordAiDraftApplicationInput,
  ReviewAiDraftInput,
} from "../ports/ai-draft-repository.js";
import type {
  PostgresEncounterNoteRepository,
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface AiRunRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  patient_id: string;
  encounter_id: string;
  doctor_id: string;
  provider: "deepseek";
  model: string;
  prompt_version: "ai-note-structuring-v1";
  request_hash: string;
  response_hash: string | null;
  status: AiRun["status"];
  correlation_id: string;
  created_at: Date;
  completed_at: Date | null;
  latency_ms: number | null;
}

interface AiDraftRow {
  id: string;
  ai_run_id: string;
  tenant_id: string;
  clinic_id: string;
  patient_id: string;
  encounter_id: string;
  doctor_id: string;
  version: 1;
  schema_version: "ai-note-draft-v1";
  candidate_json: AiDraftCandidate;
  candidate_hash: string;
  source: "DEEPSEEK";
  created_at: Date;
  review_action: "ACCEPTED" | "MODIFIED" | "REJECTED" | null;
  reviewed_at: Date | null;
}

interface AiReviewEventRow {
  id: string;
  ai_draft_id: string;
  tenant_id: string;
  clinic_id: string;
  patient_id: string;
  encounter_id: string;
  actor_id: string;
  actor_role: "DOCTOR";
  action: AiReviewEvent["action"];
  reason_code: string | null;
  before_hash: string;
  after_hash: string | null;
  resulting_note_id: string | null;
  resulting_note_version: number | null;
  resulting_note_hash: string | null;
  correlation_id: string;
  created_at: Date;
}

const RUN_COLUMNS = `
  id, tenant_id, clinic_id, patient_id, encounter_id, doctor_id, provider,
  model, prompt_version, request_hash, response_hash, status, correlation_id,
  created_at, completed_at, latency_ms`;

const DRAFT_COLUMNS = `
  d.id, d.ai_run_id, d.tenant_id, d.clinic_id, d.patient_id, d.encounter_id,
  d.doctor_id, d.version, d.schema_version, d.candidate_json, d.candidate_hash,
  d.source, d.created_at,
  review.action AS review_action, review.created_at AS reviewed_at`;

const REVIEW_COLUMNS = `
  id, ai_draft_id, tenant_id, clinic_id, patient_id, encounter_id, actor_id,
  actor_role, action, reason_code, before_hash, after_hash, resulting_note_id,
  resulting_note_version, resulting_note_hash, correlation_id, created_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function scopedIdempotencyHash(
  purpose: string,
  tenantId: string,
  clinicId: string,
  targetId: string,
  idempotencyKey: string,
): string {
  return hash(
    [purpose, tenantId, clinicId, targetId, idempotencyKey].join(":"),
  );
}

function candidateHash(candidate: AiDraftCandidate): string {
  return hash(JSON.stringify(candidate));
}

function toRun(row: AiRunRow): AiRun {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    doctorId: row.doctor_id,
    provider: row.provider,
    model: row.model,
    promptVersion: row.prompt_version,
    requestHash: row.request_hash,
    ...(row.response_hash ? { responseHash: row.response_hash } : {}),
    status: row.status,
    correlationId: row.correlation_id,
    createdAt: row.created_at.toISOString(),
    ...(row.completed_at
      ? { completedAt: row.completed_at.toISOString() }
      : {}),
    ...(row.latency_ms !== null ? { latencyMs: row.latency_ms } : {}),
  };
}

function toDraft(row: AiDraftRow): AiDraft {
  return {
    id: row.id,
    aiRunId: row.ai_run_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    doctorId: row.doctor_id,
    version: row.version,
    candidate: row.candidate_json,
    candidateHash: row.candidate_hash,
    source: row.source,
    reviewState: row.review_action ?? "PENDING_REVIEW",
    draftOnly: true,
    formalState: "blocked",
    createdAt: row.created_at.toISOString(),
    ...(row.reviewed_at ? { reviewedAt: row.reviewed_at.toISOString() } : {}),
  };
}

function toReviewEvent(row: AiReviewEventRow): AiReviewEvent {
  return {
    id: row.id,
    aiDraftId: row.ai_draft_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    action: row.action,
    ...(row.reason_code ? { reasonCode: row.reason_code } : {}),
    beforeHash: row.before_hash,
    ...(row.after_hash ? { afterHash: row.after_hash } : {}),
    ...(row.resulting_note_id
      ? { resultingNoteId: row.resulting_note_id }
      : {}),
    ...(row.resulting_note_version !== null
      ? { resultingNoteVersion: row.resulting_note_version }
      : {}),
    ...(row.resulting_note_hash
      ? { resultingNoteHash: row.resulting_note_hash }
      : {}),
    correlationId: row.correlation_id,
    createdAt: row.created_at.toISOString(),
  };
}

async function insertAudit(
  transaction: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    patientId: string;
    encounterId: string;
    actorId?: string;
    action: string;
    result: "SUCCESS" | "FAILURE";
    correlationId: string;
    aiRunId?: string;
    aiDraftId?: string;
    metadataHash?: string;
  },
): Promise<void> {
  await transaction.query(
    `INSERT INTO ai_audit_event (
      id, tenant_id, clinic_id, patient_id, encounter_id, actor_id, action,
      result, ai_run_id, ai_draft_id, correlation_id, metadata_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.patientId,
      input.encounterId,
      input.actorId ?? null,
      input.action,
      input.result,
      input.aiRunId ?? null,
      input.aiDraftId ?? null,
      input.correlationId,
      input.metadataHash ?? null,
    ],
  );
}

export class PostgresAiDraftRepository
  implements AiDraftRepository, AtomicApplyReviewedAiDraftPort
{
  constructor(
    private readonly database: TransactionalSqlExecutor,
    private readonly noteRepository?: PostgresEncounterNoteRepository,
  ) {}

  async createRun(input: CreateAiRunInput): Promise<AiRun> {
    const idempotencyKeyHash = scopedIdempotencyHash(
      "ai-run",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.idempotencyKey,
    );
    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<AiRunRow>(
        `SELECT ${RUN_COLUMNS} FROM ai_run
         WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (replayRow.request_hash !== input.requestHash) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同 AI 请求。",
            false,
          );
        }
        return toRun(replayRow);
      }

      const result = await transaction.query<AiRunRow>(
        `INSERT INTO ai_run (
          id, tenant_id, clinic_id, patient_id, encounter_id, doctor_id, provider,
          model, prompt_version, request_hash, status, correlation_id, idempotency_key_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, 'deepseek', $7, $8, $9, 'PENDING', $10, $11)
        RETURNING ${RUN_COLUMNS}`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
          input.doctorId,
          input.model,
          input.promptVersion,
          input.requestHash,
          input.correlationId,
          idempotencyKeyHash,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("AI run insert returned no row");
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.doctorId,
        action: "AI_RUN_CREATED",
        result: "SUCCESS",
        aiRunId: row.id,
        correlationId: input.correlationId,
        metadataHash: input.requestHash,
      });
      return toRun(row);
    });
  }

  async completeRunAndCreateDraft(input: CompleteAiRunInput): Promise<AiDraft> {
    return this.database.transaction(async (transaction) => {
      const updated = await transaction.query<AiRunRow>(
        `UPDATE ai_run SET status = 'SUCCEEDED', response_hash = $1, latency_ms = $2,
          completed_at = CURRENT_TIMESTAMP
         WHERE id = $3 AND tenant_id = $4 AND clinic_id = $5 AND patient_id = $6
           AND encounter_id = $7 AND status = 'PENDING'
         RETURNING ${RUN_COLUMNS}`,
        [
          input.responseHash,
          input.latencyMs,
          input.runId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
        ],
      );
      const run = updated.rows[0];
      if (!run)
        throw new AppError(
          409,
          "AI_RUN_NOT_PENDING",
          "AI 请求状态已变化，不能创建候选。",
          false,
        );
      const result = await transaction.query<{ id: string }>(
        `INSERT INTO ai_draft (
          id, ai_run_id, tenant_id, clinic_id, patient_id, encounter_id, doctor_id,
          version, schema_version, candidate_json, candidate_hash, source
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, 'DEEPSEEK')
        RETURNING id`,
        [
          randomUUID(),
          input.runId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
          run.doctor_id,
          input.candidate.schemaVersion,
          JSON.stringify(input.candidate),
          candidateHash(input.candidate),
        ],
      );
      const inserted = result.rows[0];
      if (!inserted) throw new Error("AI draft insert returned no row");
      const selected = await transaction.query<AiDraftRow>(
        `SELECT ${DRAFT_COLUMNS}
         FROM ai_draft d
         LEFT JOIN LATERAL (
           SELECT action, created_at FROM ai_review_event
           WHERE ai_draft_id = d.id AND action IN ('ACCEPTED', 'MODIFIED', 'REJECTED')
           ORDER BY created_at DESC LIMIT 1
         ) review ON TRUE
         WHERE d.id = $1`,
        [inserted.id],
      );
      const row = selected.rows[0];
      if (!row) throw new Error("AI draft read-after-write returned no row");
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: run.doctor_id,
        action: "AI_DRAFT_CREATED",
        result: "SUCCESS",
        aiRunId: input.runId,
        aiDraftId: row.id,
        correlationId: input.correlationId,
        metadataHash: row.candidate_hash,
      });
      return toDraft(row);
    });
  }

  async failRun(input: FailAiRunInput): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `UPDATE ai_run SET status = $1, error_code = $2, completed_at = CURRENT_TIMESTAMP
         WHERE id = $3 AND tenant_id = $4 AND clinic_id = $5 AND patient_id = $6
           AND encounter_id = $7 AND status = 'PENDING'`,
        [
          input.status,
          input.errorCode,
          input.runId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
        ],
      );
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        action: "AI_RUN_FAILED",
        result: "FAILURE",
        aiRunId: input.runId,
        correlationId: input.correlationId,
        metadataHash: hash(`${input.status}:${input.errorCode}`),
      });
    });
  }

  async findDraft(input: FindAiDraftInput): Promise<AiDraft | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AiDraftRow>(
        `SELECT ${DRAFT_COLUMNS}
         FROM ai_draft d
         LEFT JOIN LATERAL (
           SELECT action, created_at FROM ai_review_event
           WHERE ai_draft_id = d.id AND action IN ('ACCEPTED', 'MODIFIED', 'REJECTED')
           ORDER BY created_at DESC LIMIT 1
         ) review ON TRUE
         WHERE d.id = $1 AND d.tenant_id = $2 AND d.clinic_id = $3
           AND d.patient_id = $4 AND d.encounter_id = $5`,
        [
          input.aiDraftId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
        ],
      );
      const row = result.rows[0];
      if (!row) return undefined;
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.actorId,
        action: "AI_DRAFT_VIEWED",
        result: "SUCCESS",
        aiRunId: row.ai_run_id,
        aiDraftId: row.id,
        correlationId: input.correlationId,
        metadataHash: row.candidate_hash,
      });
      return toDraft(row);
    });
  }

  async findLatestPendingDraft(
    input: FindLatestPendingAiDraftInput,
  ): Promise<AiDraft | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AiDraftRow>(
        `SELECT ${DRAFT_COLUMNS}
         FROM ai_draft d
         LEFT JOIN LATERAL (
           SELECT action, created_at FROM ai_review_event
           WHERE ai_draft_id = d.id AND action IN ('ACCEPTED', 'MODIFIED', 'REJECTED')
           ORDER BY created_at DESC LIMIT 1
         ) review ON TRUE
         WHERE d.tenant_id = $1 AND d.clinic_id = $2 AND d.patient_id = $3
           AND d.encounter_id = $4 AND review.action IS NULL
         ORDER BY d.created_at DESC, d.id DESC
         LIMIT 1`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
        ],
      );
      const row = result.rows[0];
      if (!row) return undefined;
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.actorId,
        action: "AI_DRAFT_RECOVERED_FOR_REVIEW",
        result: "SUCCESS",
        aiRunId: row.ai_run_id,
        aiDraftId: row.id,
        correlationId: input.correlationId,
        metadataHash: row.candidate_hash,
      });
      return toDraft(row);
    });
  }

  async findDraftByRun(
    input: Omit<FindAiDraftInput, "aiDraftId"> & { runId: string },
  ): Promise<AiDraft | undefined> {
    const result = await this.database.query<AiDraftRow>(
      `SELECT ${DRAFT_COLUMNS}
       FROM ai_draft d
       LEFT JOIN LATERAL (
         SELECT action, created_at FROM ai_review_event
         WHERE ai_draft_id = d.id AND action IN ('ACCEPTED', 'MODIFIED', 'REJECTED')
         ORDER BY created_at DESC LIMIT 1
       ) review ON TRUE
       WHERE d.ai_run_id = $1 AND d.tenant_id = $2 AND d.clinic_id = $3
         AND d.patient_id = $4 AND d.encounter_id = $5`,
      [
        input.runId,
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.encounterId,
      ],
    );
    const row = result.rows[0];
    return row ? toDraft(row) : undefined;
  }

  async reviewDraft(
    input: ReviewAiDraftInput,
  ): Promise<{ draft: AiDraft; event: AiReviewEvent }> {
    const idempotencyKeyHash = scopedIdempotencyHash(
      "ai-review",
      input.context.tenantId,
      input.context.clinicId,
      input.aiDraftId,
      input.idempotencyKey,
    );
    return this.database.transaction(async (transaction) => {
      const draft = await this.findDraftForUpdate(transaction, input);
      if (draft.version !== input.expectedDraftVersion) {
        throw new AppError(
          409,
          "AI_DRAFT_VERSION_CONFLICT",
          "AI 候选版本已变化，请刷新后重试。",
          false,
        );
      }
      const replay = await transaction.query<AiReviewEventRow>(
        `SELECT ${REVIEW_COLUMNS} FROM ai_review_event
         WHERE tenant_id = $1 AND clinic_id = $2 AND ai_draft_id = $3
           AND idempotency_key_hash = $4 FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.aiDraftId,
          idempotencyKeyHash,
        ],
      );
      if (replay.rows[0]) {
        const existing = replay.rows[0];
        if (existing.action !== input.action) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同审核操作。",
            false,
          );
        }
        return { draft, event: toReviewEvent(existing) };
      }
      if (draft.reviewState !== "PENDING_REVIEW") {
        throw new AppError(
          409,
          "AI_DRAFT_NOT_REVIEWABLE",
          "AI 候选已经完成审核，不能覆盖历史。",
          false,
        );
      }
      const afterHash = input.candidateAfterReview
        ? candidateHash(input.candidateAfterReview)
        : null;
      const result = await transaction.query<AiReviewEventRow>(
        `INSERT INTO ai_review_event (
          id, ai_draft_id, tenant_id, clinic_id, patient_id, encounter_id, actor_id,
          actor_role, action, reason_code, before_hash, after_hash, correlation_id,
          idempotency_key_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'DOCTOR', $8, $9, $10, $11, $12, $13)
        RETURNING ${REVIEW_COLUMNS}`,
        [
          randomUUID(),
          input.aiDraftId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
          input.actorId,
          input.action,
          input.reasonCode ?? null,
          draft.candidateHash,
          afterHash,
          input.correlationId,
          idempotencyKeyHash,
        ],
      );
      const eventRow = result.rows[0];
      if (!eventRow) throw new Error("AI review insert returned no row");
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.actorId,
        action: "AI_DRAFT_REVIEWED",
        result: "SUCCESS",
        aiRunId: draft.aiRunId,
        aiDraftId: draft.id,
        correlationId: input.correlationId,
        metadataHash: hash(
          `${input.action}:${eventRow.before_hash}:${eventRow.after_hash ?? ""}`,
        ),
      });
      return {
        draft: {
          ...draft,
          reviewState: input.action,
          reviewedAt: eventRow.created_at.toISOString(),
        },
        event: toReviewEvent(eventRow),
      };
    });
  }

  async recordApplication(
    input: RecordAiDraftApplicationInput,
  ): Promise<AiReviewEvent> {
    const idempotencyKeyHash = scopedIdempotencyHash(
      "ai-apply",
      input.context.tenantId,
      input.context.clinicId,
      input.aiDraftId,
      input.idempotencyKey,
    );
    return this.database.transaction(async (transaction) => {
      const draft = await this.findDraftForUpdate(transaction, input);
      if (draft.version !== input.expectedDraftVersion) {
        throw new AppError(
          409,
          "AI_DRAFT_VERSION_CONFLICT",
          "AI 候选版本已变化，请刷新后重试。",
          false,
        );
      }
      if (!(
        draft.reviewState === "ACCEPTED" || draft.reviewState === "MODIFIED"
      )) {
        throw new AppError(
          409,
          "AI_DRAFT_NOT_APPROVED_FOR_APPLICATION",
          "只有医生接受后的 AI 候选可以应用到病历草稿。",
          false,
        );
      }
      const replay = await transaction.query<AiReviewEventRow>(
        `SELECT ${REVIEW_COLUMNS} FROM ai_review_event
         WHERE tenant_id = $1 AND clinic_id = $2 AND ai_draft_id = $3
           AND idempotency_key_hash = $4 FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.aiDraftId,
          idempotencyKeyHash,
        ],
      );
      if (replay.rows[0]) return toReviewEvent(replay.rows[0]);
      const result = await transaction.query<AiReviewEventRow>(
        `INSERT INTO ai_review_event (
          id, ai_draft_id, tenant_id, clinic_id, patient_id, encounter_id, actor_id,
          actor_role, action, before_hash, resulting_note_id, resulting_note_version,
          resulting_note_hash, correlation_id, idempotency_key_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'DOCTOR', 'APPLIED_TO_NOTE_DRAFT', $8, $9, $10, $11, $12, $13)
        RETURNING ${REVIEW_COLUMNS}`,
        [
          randomUUID(),
          input.aiDraftId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
          input.actorId,
          draft.candidateHash,
          input.resultingNoteId,
          input.resultingNoteVersion,
          input.resultingNoteHash,
          input.correlationId,
          idempotencyKeyHash,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("AI application event insert returned no row");
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.actorId,
        action: "AI_DRAFT_APPLIED_TO_NOTE_DRAFT",
        result: "SUCCESS",
        aiRunId: draft.aiRunId,
        aiDraftId: draft.id,
        correlationId: input.correlationId,
        metadataHash: input.resultingNoteHash,
      });
      return toReviewEvent(row);
    });
  }

  async applyReviewedAiDraftToNoteDraft(
    input: AtomicApplyReviewedAiDraftInput,
  ): Promise<AtomicApplyReviewedAiDraftResult> {
    const noteRepository = this.noteRepository;
    if (!noteRepository) {
      throw new AppError(
        503,
        "AI_ATOMIC_APPLY_UNCONFIGURED",
        "AI 候选原子应用未配置，系统不会写入病历草稿。",
        false,
      );
    }

    const applicationIdempotencyHash = scopedIdempotencyHash(
      "ai-apply",
      input.context.tenantId,
      input.context.clinicId,
      input.aiDraftId,
      input.idempotencyKey,
    );
    return this.database.transaction(async (transaction) => {
      const draft = await this.findDraftForUpdate(transaction, input);
      if (draft.version !== input.expectedDraftVersion) {
        throw new AppError(
          409,
          "AI_DRAFT_VERSION_CONFLICT",
          "AI 候选版本已变化，请刷新后重试。",
          false,
        );
      }
      if (!(
        draft.reviewState === "ACCEPTED" || draft.reviewState === "MODIFIED"
      )) {
        throw new AppError(
          409,
          "AI_DRAFT_NOT_APPROVED_FOR_APPLICATION",
          "只有医生接受后的 AI 候选可以应用到病历草稿。",
          false,
        );
      }

      const existingApplication = await transaction.query<{ id: string }>(
        `SELECT id FROM ai_review_event
         WHERE tenant_id = $1 AND clinic_id = $2 AND ai_draft_id = $3
           AND action = 'APPLIED_TO_NOTE_DRAFT'
         FOR UPDATE`,
        [input.context.tenantId, input.context.clinicId, input.aiDraftId],
      );
      if (existingApplication.rows[0]) {
        throw new AppError(
          409,
          "AI_DRAFT_ALREADY_APPLIED",
          "该 AI 候选已应用到病历草稿，重复应用已拒绝。",
          false,
        );
      }

      const note = await noteRepository.saveDraftInTransaction(transaction, {
        context: input.context,
        encounterId: input.encounterId,
        patientId: input.patientId,
        authorId: input.actorId,
        idempotencyKey: input.idempotencyKey,
        draft: input.note,
        correlationId: input.correlationId,
      });
      const result = await transaction.query<AiReviewEventRow>(
        `INSERT INTO ai_review_event (
          id, ai_draft_id, tenant_id, clinic_id, patient_id, encounter_id, actor_id,
          actor_role, action, before_hash, resulting_note_id, resulting_note_version,
          resulting_note_hash, correlation_id, idempotency_key_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'DOCTOR', 'APPLIED_TO_NOTE_DRAFT', $8, $9, $10, $11, $12, $13)
        RETURNING ${REVIEW_COLUMNS}`,
        [
          randomUUID(),
          input.aiDraftId,
          input.context.tenantId,
          input.context.clinicId,
          input.patientId,
          input.encounterId,
          input.actorId,
          draft.candidateHash,
          note.id,
          note.version,
          note.provenance.contentHash,
          input.correlationId,
          applicationIdempotencyHash,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("AI application event insert returned no row");
      await insertAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorId: input.actorId,
        action: "AI_DRAFT_APPLIED_TO_NOTE_DRAFT",
        result: "SUCCESS",
        aiRunId: draft.aiRunId,
        aiDraftId: draft.id,
        correlationId: input.correlationId,
        metadataHash: note.provenance.contentHash,
      });
      return { note, application: toReviewEvent(row) };
    });
  }

  private async findDraftForUpdate(
    transaction: SqlExecutor,
    input: Pick<
      FindAiDraftInput,
      "context" | "encounterId" | "patientId" | "aiDraftId"
    >,
  ): Promise<AiDraft> {
    const result = await transaction.query<AiDraftRow>(
      `SELECT ${DRAFT_COLUMNS}
       FROM ai_draft d
       LEFT JOIN LATERAL (
         SELECT action, created_at FROM ai_review_event
         WHERE ai_draft_id = d.id AND action IN ('ACCEPTED', 'MODIFIED', 'REJECTED')
         ORDER BY created_at DESC LIMIT 1
       ) review ON TRUE
       WHERE d.id = $1 AND d.tenant_id = $2 AND d.clinic_id = $3
         AND d.patient_id = $4 AND d.encounter_id = $5
       FOR UPDATE OF d`,
      [
        input.aiDraftId,
        input.context.tenantId,
        input.context.clinicId,
        input.patientId,
        input.encounterId,
      ],
    );
    const row = result.rows[0];
    if (!row)
      throw new AppError(
        404,
        "AI_DRAFT_NOT_FOUND",
        "当前接诊范围内不存在 AI 候选。",
        false,
      );
    return toDraft(row);
  }
}
