import type {
  AiDraft,
  AiDraftCandidate,
  AiReviewAction,
  AiReviewEvent,
  AiRun,
  AiRunStatus,
} from "../domain/ai-draft.js";
import type { RequestContext } from "../domain/patient.js";

export interface CreateAiRunInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  doctorId: string;
  model: string;
  promptVersion: "ai-note-structuring-v1";
  requestHash: string;
  idempotencyKey: string;
  correlationId: string;
}

export interface CompleteAiRunInput {
  context: RequestContext;
  runId: string;
  patientId: string;
  encounterId: string;
  candidate: AiDraftCandidate;
  responseHash: string;
  latencyMs: number;
  correlationId: string;
}

export interface FailAiRunInput {
  context: RequestContext;
  runId: string;
  patientId: string;
  encounterId: string;
  status: Exclude<AiRunStatus, "PENDING" | "SUCCEEDED">;
  errorCode: string;
  correlationId: string;
}

export interface FindAiDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  aiDraftId: string;
  actorId: string;
  correlationId: string;
}

export interface ReviewAiDraftInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  aiDraftId: string;
  actorId: string;
  action: AiReviewAction;
  reasonCode?: string;
  candidateAfterReview?: AiDraftCandidate;
  expectedDraftVersion: number;
  idempotencyKey: string;
  correlationId: string;
}

export interface RecordAiDraftApplicationInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  aiDraftId: string;
  actorId: string;
  expectedDraftVersion: number;
  resultingNoteId: string;
  resultingNoteVersion: number;
  resultingNoteHash: string;
  idempotencyKey: string;
  correlationId: string;
}

/**
 * AI working-layer repository. Every operation is tenant/clinic/patient/encounter
 * scoped. It must not write FHIR/ERP records and must write its audit evidence
 * transactionally with every high-risk state mutation.
 */
export interface AiDraftRepository {
  createRun(input: CreateAiRunInput): Promise<AiRun>;
  completeRunAndCreateDraft(input: CompleteAiRunInput): Promise<AiDraft>;
  failRun(input: FailAiRunInput): Promise<void>;
  findDraft(input: FindAiDraftInput): Promise<AiDraft | undefined>;
  findDraftByRun(input: Omit<FindAiDraftInput, "aiDraftId"> & { runId: string }): Promise<AiDraft | undefined>;
  reviewDraft(input: ReviewAiDraftInput): Promise<{
    draft: AiDraft;
    event: AiReviewEvent;
  }>;
  recordApplication(input: RecordAiDraftApplicationInput): Promise<AiReviewEvent>;
}
