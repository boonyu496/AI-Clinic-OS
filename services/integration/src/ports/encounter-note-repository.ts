import type { EncounterDraftSummary } from "../domain/doctor-workspace.js";
import type {
  EncounterNoteDraft,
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
}
