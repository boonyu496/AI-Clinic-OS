import type { RequestContext } from "../domain/patient.js";
import type { DiagnosisCandidateOutcome } from "../domain/diagnosis-code-candidates.js";

export interface DiagnosisCandidateStoredItem {
  name: string;
  evidenceQuote: string;
  evidenceField: "subjective" | "objective";
  catalogBound: boolean;
  code?: string;
  display?: string;
  unboundReason?: string;
}

export interface DiagnosisCandidateRunRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  doctorId: string;
  aiRunId?: string;
  promptVersion: string;
  requestHash: string;
  responseHash?: string;
  catalogReleaseId?: string;
  catalogVersionLabel?: string;
  outcome: DiagnosisCandidateOutcome | "FAILED";
  redFlag: boolean;
  items: DiagnosisCandidateStoredItem[];
  correlationId: string;
}

export interface SaveDiagnosisCandidateRunInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  doctorId: string;
  idempotencyKey: string;
  correlationId: string;
  requestHash: string;
  responseHash?: string;
  promptVersion: string;
  model?: string;
  provider?: string;
  errorCode?: string;
  catalogReleaseId?: string;
  catalogVersionLabel?: string;
  outcome: DiagnosisCandidateOutcome | "FAILED";
  redFlag: boolean;
  items: DiagnosisCandidateStoredItem[];
  recordAiRun: boolean;
}

export interface ReviewDiagnosisCandidateRunInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  runId: string;
  actorId: string;
  action: "ACCEPTED" | "IGNORED";
  candidateIndex: number;
  codeHash?: string;
  idempotencyKey: string;
  correlationId: string;
}

export interface DiagnosisCodeCandidateRunRepository {
  saveRun(
    input: SaveDiagnosisCandidateRunInput,
  ): Promise<DiagnosisCandidateRunRecord>;
  reviewRun(input: ReviewDiagnosisCandidateRunInput): Promise<void>;
}
