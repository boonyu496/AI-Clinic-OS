import type {
  DiagnosisDraft,
  DiagnosisDraftInput,
} from "../domain/diagnosis-draft.js";
import type { RequestContext } from "../domain/patient.js";

export interface FindDiagnosisDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  correlationId: string;
}

export interface SaveDiagnosisDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  idempotencyKey: string;
  draft: DiagnosisDraftInput;
  correlationId: string;
}

/**
 * 只保存未签署的诊断工作草稿。禁止用此端口创建 confirmed 或 final 临床诊断事实。
 */
export interface DiagnosisDraftRepository {
  findDraft(
    input: FindDiagnosisDraftInput,
  ): Promise<DiagnosisDraft | undefined>;
  saveDraft(input: SaveDiagnosisDraftInput): Promise<DiagnosisDraft>;
}
