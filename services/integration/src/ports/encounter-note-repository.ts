import type { EncounterDraftSummary } from "../domain/doctor-workspace.js";
import type {
  EncounterNoteDraft,
  EncounterNoteRevision,
  NoteCorrectionInput,
  NoteDraftInput,
} from "../domain/clinical-note.js";
import type { RequestContext } from "../domain/patient.js";

export interface SaveEncounterNoteDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  idempotencyKey: string;
  draft: NoteDraftInput;
  correlationId: string;
}

export interface FindEncounterNoteDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  correlationId: string;
}

export interface FindEncounterDraftSummariesInput {
  context: RequestContext;
  patientId: string;
  encounterIds: readonly string[];
}

/**
 * 病历草稿属于工作层数据。生产实现必须在同一事务内记录不可变审计事件、
 * 限制 (tenant_id, clinic_id, encounter_id) 范围，并实施乐观并发控制。
 * 已签署病历不属于此端口，不能被此接口覆写。
 */
export interface EncounterNoteRepository {
  findDraft(
    input: FindEncounterNoteDraftInput,
  ): Promise<EncounterNoteDraft | undefined>;
  findDraftSummaries(
    input: FindEncounterDraftSummariesInput,
  ): Promise<EncounterDraftSummary[]>;
  saveDraft(input: SaveEncounterNoteDraftInput): Promise<EncounterNoteDraft>;
  /** R1：医生显式确认；同一幂等键重放安全。 */
  confirmNote(
    input: ConfirmEncounterNoteInput,
  ): Promise<ConfirmEncounterNoteResult>;
  /** R2-R5：对已确认病历追加补正修订；原稿不可变，幂等键重放安全。 */
  correctNote(
    input: CorrectEncounterNoteInput,
  ): Promise<CorrectEncounterNoteResult>;
  /** R6：按修订号升序返回完整修订链（原稿 + 全部补正）。 */
  listRevisions(
    input: FindEncounterNoteRevisionsInput,
  ): Promise<EncounterNoteRevision[]>;
}

export interface ConfirmEncounterNoteInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  idempotencyKey: string;
  correlationId: string;
}

export interface ConfirmEncounterNoteResult {
  revision: EncounterNoteRevision;
  note: EncounterNoteDraft;
  /** 同一幂等键重放命中既有确认快照时为 true。 */
  replayed: boolean;
}

export interface CorrectEncounterNoteInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  idempotencyKey: string;
  correction: NoteCorrectionInput;
  correlationId: string;
}

export interface CorrectEncounterNoteResult {
  revision: EncounterNoteRevision;
  note: EncounterNoteDraft;
  /** 同一幂等键重放命中既有补正修订时为 true。 */
  replayed: boolean;
}

export interface FindEncounterNoteRevisionsInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
}
