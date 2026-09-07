import { createHash } from "node:crypto";
import type { ScribeTranscript } from "../../domain/clinical-scribe-transcript.js";
import { AppError } from "../../errors.js";
import type {
  ClinicalScribeTranscriptLookupInput,
  ClinicalScribeTranscriptRepository,
  CreateClinicalScribeTranscriptInput,
  SaveScribeWorkingNoteDraftInput,
  ScribeWorkingNoteDraft,
  UpdateClinicalScribeTranscriptInput,
} from "../../ports/clinical-scribe-transcript-repository.js";

export type ClinicalScribeTranscriptAuditAction =
  | "TRANSCRIPT_INGESTED"
  | "TRANSCRIPT_VIEWED"
  | "SPEAKER_LABELED"
  | "SPAN_REVISED"
  | "NOTE_DRAFT_GENERATED"
  | "NOTE_DRAFT_VIEWED";

export interface ClinicalScribeTranscriptAuditEvent {
  action: ClinicalScribeTranscriptAuditAction;
  outcome: "SUCCEEDED" | "FAILED";
  tenantId: string;
  clinicId: string;
  encounterId: string;
  sessionId: string;
  actorId: string;
  correlationId: string;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function scopeKey(input: {
  context: { tenantId: string; clinicId: string };
  sessionId: string;
}): string {
  return [input.context.tenantId, input.context.clinicId, input.sessionId].join(
    ":",
  );
}

function cloneTranscript(transcript: ScribeTranscript): ScribeTranscript {
  return structuredClone(transcript);
}

function cloneDraft(draft: ScribeWorkingNoteDraft): ScribeWorkingNoteDraft {
  return structuredClone(draft);
}

export class InMemoryClinicalScribeTranscriptRepository implements ClinicalScribeTranscriptRepository {
  readonly auditEvents: ClinicalScribeTranscriptAuditEvent[] = [];
  failAudit = false;
  private readonly transcripts = new Map<string, ScribeTranscript>();
  private readonly drafts = new Map<string, ScribeWorkingNoteDraft>();
  private readonly createReplays = new Map<string, string>();
  private readonly draftReplays = new Map<string, string>();

  async findBySession(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeTranscript | undefined> {
    const transcript = this.transcripts.get(scopeKey(input));
    if (!transcript || transcript.encounterId !== input.encounterId) {
      return undefined;
    }
    this.appendAudit({
      action: "TRANSCRIPT_VIEWED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return cloneTranscript(transcript);
  }

  async create(
    input: CreateClinicalScribeTranscriptInput,
  ): Promise<{ transcript: ScribeTranscript; replayed: boolean }> {
    const replayKey = hash(`${scopeKey(input)}:INGEST:${input.idempotencyKey}`);
    const replayId = this.createReplays.get(replayKey);
    if (replayId) {
      const replay = this.transcripts.get(scopeKey(input));
      if (replay)
        return { transcript: cloneTranscript(replay), replayed: true };
    }
    if (this.transcripts.has(scopeKey(input))) {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_TRANSCRIPT_EXISTS",
        "当前录音会话已存在转写。",
        false,
      );
    }
    this.appendAudit({
      action: "TRANSCRIPT_INGESTED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    this.transcripts.set(scopeKey(input), cloneTranscript(input.transcript));
    this.createReplays.set(replayKey, input.transcript.id);
    return { transcript: cloneTranscript(input.transcript), replayed: false };
  }

  async update(
    input: UpdateClinicalScribeTranscriptInput,
  ): Promise<ScribeTranscript> {
    const current = this.transcripts.get(scopeKey(input));
    if (!current || current.encounterId !== input.encounterId) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_TRANSCRIPT_NOT_FOUND",
        "未找到当前转写。",
        false,
      );
    }
    this.appendAudit({
      action: input.auditAction,
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    this.transcripts.set(scopeKey(input), cloneTranscript(input.transcript));
    return cloneTranscript(input.transcript);
  }

  async findNoteDraft(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeWorkingNoteDraft | undefined> {
    const draft = this.drafts.get(scopeKey(input));
    if (!draft || draft.encounterId !== input.encounterId) return undefined;
    this.appendAudit({
      action: "NOTE_DRAFT_VIEWED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return cloneDraft(draft);
  }

  async saveNoteDraft(
    input: SaveScribeWorkingNoteDraftInput,
  ): Promise<{ draft: ScribeWorkingNoteDraft; replayed: boolean }> {
    const replayKey = hash(`${scopeKey(input)}:DRAFT:${input.idempotencyKey}`);
    const replayId = this.draftReplays.get(replayKey);
    if (replayId) {
      const replay = this.drafts.get(scopeKey(input));
      if (replay) return { draft: cloneDraft(replay), replayed: true };
    }
    this.appendAudit({
      action: "NOTE_DRAFT_GENERATED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    this.drafts.set(scopeKey(input), cloneDraft(input.draft));
    this.draftReplays.set(replayKey, input.draft.id);
    return { draft: cloneDraft(input.draft), replayed: false };
  }

  private appendAudit(event: ClinicalScribeTranscriptAuditEvent): void {
    if (this.failAudit) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
        "录音审计暂不可用，操作未执行。",
        true,
      );
    }
    this.auditEvents.push(event);
  }
}
