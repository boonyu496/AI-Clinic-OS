import { createHash, randomUUID } from "node:crypto";
import type { ScribeTranscript } from "../domain/clinical-scribe-transcript.js";
import { AppError } from "../errors.js";
import type {
  ClinicalScribeTranscriptLookupInput,
  ClinicalScribeTranscriptRepository,
  CreateClinicalScribeTranscriptInput,
  SaveScribeWorkingNoteDraftInput,
  ScribeWorkingNoteDraft,
  UpdateClinicalScribeTranscriptInput,
} from "../ports/clinical-scribe-transcript-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface TranscriptRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  encounter_id: string;
  session_id: string;
  version: number;
  provider: string;
  model: string;
  model_version: string;
  language: string;
  spans_json: ScribeTranscript["spans"];
  created_at: Date;
  updated_at: Date;
}

interface DraftRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  encounter_id: string;
  session_id: string;
  transcript_id: string;
  formal_state: "DRAFT_AI_GENERATED";
  draft_only: boolean;
  fields_json: ScribeWorkingNoteDraft["fields"];
  generator_provider: string;
  generator_model: string;
  generator_model_version: string;
  original_transcript_hash: string;
  version: number;
  created_at: Date;
}

const TRANSCRIPT_COLUMNS = `
  id, tenant_id, clinic_id, encounter_id, session_id, version, provider, model,
  model_version, language, spans_json, created_at, updated_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function idempotencyHash(
  input: ClinicalScribeTranscriptLookupInput,
  action: string,
  idempotencyKey: string,
): string {
  return hash(
    [
      "clinical-scribe-transcript",
      input.context.tenantId,
      input.context.clinicId,
      input.sessionId,
      action,
      idempotencyKey,
    ].join(":"),
  );
}

function toTranscript(row: TranscriptRow): ScribeTranscript {
  return {
    id: row.id,
    sessionId: row.session_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    encounterId: row.encounter_id,
    version: row.version,
    provider: row.provider,
    model: row.model,
    modelVersion: row.model_version,
    language: row.language,
    spans: row.spans_json,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toDraft(row: DraftRow): ScribeWorkingNoteDraft {
  return {
    id: row.id,
    transcriptId: row.transcript_id,
    sessionId: row.session_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    encounterId: row.encounter_id,
    formalState: "DRAFT_AI_GENERATED",
    draftOnly: true,
    fields: row.fields_json,
    generatorProvider: row.generator_provider,
    generatorModel: row.generator_model,
    generatorModelVersion: row.generator_model_version,
    originalTranscriptHash: row.original_transcript_hash,
    version: row.version,
    createdAt: row.created_at.toISOString(),
  };
}

function auditReferenceHash(input: {
  tenantId: string;
  clinicId: string;
  encounterId: string;
  sessionId: string;
  eventType: string;
  outcome: string;
  actorId: string;
  correlationId: string;
}): string {
  return hash(
    [
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId,
      input.eventType,
      input.outcome,
      input.actorId,
      input.correlationId,
    ].join(":"),
  );
}

async function appendAudit(
  database: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    sessionId: string;
    eventType: string;
    actorId: string;
    correlationId: string;
    idempotencyKeyHash?: string;
  },
): Promise<void> {
  await database.query(
    `INSERT INTO clinical_scribe_audit_event (
      id, tenant_id, clinic_id, encounter_id, session_id, event_type, outcome,
      actor_id, actor_role, correlation_id, idempotency_key_hash,
      reference_hash, failure_code, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'SUCCEEDED', $7, 'DOCTOR', $8, $9, $10, NULL, CURRENT_TIMESTAMP)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.encounterId,
      input.sessionId,
      input.eventType,
      input.actorId,
      input.correlationId,
      input.idempotencyKeyHash ?? null,
      auditReferenceHash({ ...input, outcome: "SUCCEEDED" }),
    ],
  );
}

export class PostgresClinicalScribeTranscriptRepository implements ClinicalScribeTranscriptRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findBySession(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeTranscript | undefined> {
    const result = await this.database.query<TranscriptRow>(
      `SELECT ${TRANSCRIPT_COLUMNS}
       FROM clinical_scribe_transcript
       WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3 AND encounter_id = $4`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.sessionId,
        input.encounterId,
      ],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    await appendAudit(this.database, {
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      eventType: "TRANSCRIPT_VIEWED",
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return toTranscript(row);
  }

  async create(
    input: CreateClinicalScribeTranscriptInput,
  ): Promise<{ transcript: ScribeTranscript; replayed: boolean }> {
    const keyHash = idempotencyHash(input, "INGEST", input.idempotencyKey);
    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<TranscriptRow>(
        `SELECT ${TRANSCRIPT_COLUMNS}
         FROM clinical_scribe_transcript
         WHERE tenant_id = $1 AND clinic_id = $2 AND ingest_idempotency_key_hash = $3`,
        [input.context.tenantId, input.context.clinicId, keyHash],
      );
      if (replay.rows[0]) {
        return { transcript: toTranscript(replay.rows[0]), replayed: true };
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: "TRANSCRIPT_INGESTED",
        actorId: input.actor.id,
        correlationId: input.correlationId,
        idempotencyKeyHash: keyHash,
      });
      const inserted = await transaction.query<TranscriptRow>(
        `INSERT INTO clinical_scribe_transcript (
          id, tenant_id, clinic_id, encounter_id, session_id, version, provider,
          model, model_version, language, spans_json, ingest_idempotency_key_hash,
          created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14)
        RETURNING ${TRANSCRIPT_COLUMNS}`,
        [
          input.transcript.id,
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          input.transcript.version,
          input.transcript.provider,
          input.transcript.model,
          input.transcript.modelVersion,
          input.transcript.language,
          JSON.stringify(input.transcript.spans),
          keyHash,
          input.transcript.createdAt,
          input.transcript.updatedAt,
        ],
      );
      const row = inserted.rows[0];
      if (!row) {
        throw new AppError(
          503,
          "CLINICAL_SCRIBE_TRANSCRIPT_UNAVAILABLE",
          "转写未能保存。",
          true,
        );
      }
      return { transcript: toTranscript(row), replayed: false };
    });
  }

  async update(
    input: UpdateClinicalScribeTranscriptInput,
  ): Promise<ScribeTranscript> {
    return this.database.transaction(async (transaction) => {
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: input.auditAction,
        actorId: input.actor.id,
        correlationId: input.correlationId,
      });
      const updated = await transaction.query<TranscriptRow>(
        `UPDATE clinical_scribe_transcript
         SET version = $5, spans_json = $6::jsonb, updated_at = $7
         WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3
           AND encounter_id = $4 AND version = $8
         RETURNING ${TRANSCRIPT_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.sessionId,
          input.encounterId,
          input.transcript.version,
          JSON.stringify(input.transcript.spans),
          input.transcript.updatedAt,
          input.transcript.version - 1,
        ],
      );
      const row = updated.rows[0];
      if (!row) {
        throw new AppError(
          409,
          "TRANSCRIPT_VERSION_CONFLICT",
          "转写已更新，请刷新后重试。",
          false,
        );
      }
      return toTranscript(row);
    });
  }

  async findNoteDraft(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeWorkingNoteDraft | undefined> {
    const result = await this.database.query<DraftRow>(
      `SELECT id, tenant_id, clinic_id, encounter_id, session_id, transcript_id,
              formal_state, draft_only, fields_json, generator_provider,
              generator_model, generator_model_version, original_transcript_hash,
              version, created_at
       FROM clinical_scribe_working_note_draft
       WHERE tenant_id = $1 AND clinic_id = $2 AND session_id = $3 AND encounter_id = $4`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.sessionId,
        input.encounterId,
      ],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    await appendAudit(this.database, {
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      eventType: "NOTE_DRAFT_VIEWED",
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return toDraft(row);
  }

  async saveNoteDraft(
    input: SaveScribeWorkingNoteDraftInput,
  ): Promise<{ draft: ScribeWorkingNoteDraft; replayed: boolean }> {
    const keyHash = idempotencyHash(input, "DRAFT", input.idempotencyKey);
    return this.database.transaction(async (transaction) => {
      // Serialize competing saves of the same original transcript. Both
      // requests may have generated a candidate, but only one draft/audit
      // is committed and the other returns its existing idempotent result.
      const session = await transaction.query<{ status: string }>(
        `SELECT status FROM clinical_scribe_session
         WHERE tenant_id=$1 AND clinic_id=$2 AND encounter_id=$3 AND id=$4
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
        ],
      );
      if (!session.rows[0] || session.rows[0].status === "CONSENT_WITHDRAWN")
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_CONSENT_WITHDRAWN",
          "会话不可使用或同意已撤回，未保存提炼草稿。",
          false,
        );
      const replay = await transaction.query<DraftRow>(
        `SELECT id, tenant_id, clinic_id, encounter_id, session_id, transcript_id,
                formal_state, draft_only, fields_json, generator_provider,
                generator_model, generator_model_version, original_transcript_hash,
                version, created_at
         FROM clinical_scribe_working_note_draft
         WHERE tenant_id = $1 AND clinic_id = $2 AND draft_idempotency_key_hash = $3`,
        [input.context.tenantId, input.context.clinicId, keyHash],
      );
      if (replay.rows[0]) {
        return { draft: toDraft(replay.rows[0]), replayed: true };
      }
      await appendAudit(transaction, {
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        eventType: "NOTE_DRAFT_GENERATED",
        actorId: input.actor.id,
        correlationId: input.correlationId,
        idempotencyKeyHash: keyHash,
      });
      const inserted = await transaction.query<DraftRow>(
        `INSERT INTO clinical_scribe_working_note_draft (
          id, tenant_id, clinic_id, encounter_id, session_id, transcript_id,
          formal_state, draft_only, fields_json, generator_provider,
          generator_model, generator_model_version, original_transcript_hash,
          version, draft_idempotency_key_hash, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'DRAFT_AI_GENERATED',TRUE,$7::jsonb,$8,$9,$10,$11,$12,$13,$14)
        RETURNING id, tenant_id, clinic_id, encounter_id, session_id, transcript_id,
                  formal_state, draft_only, fields_json, generator_provider,
                  generator_model, generator_model_version, original_transcript_hash,
                  version, created_at`,
        [
          input.draft.id,
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.sessionId,
          input.draft.transcriptId,
          JSON.stringify(input.draft.fields),
          input.draft.generatorProvider,
          input.draft.generatorModel,
          input.draft.generatorModelVersion,
          input.draft.originalTranscriptHash,
          input.draft.version,
          keyHash,
          input.draft.createdAt,
        ],
      );
      const row = inserted.rows[0];
      if (!row) {
        throw new AppError(
          503,
          "CLINICAL_SCRIBE_NOTE_DRAFT_UNAVAILABLE",
          "病历草稿未能保存。",
          true,
        );
      }
      return { draft: toDraft(row), replayed: false };
    });
  }
}
