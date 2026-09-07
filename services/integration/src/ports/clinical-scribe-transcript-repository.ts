import type { ScribeTranscript } from "../domain/clinical-scribe-transcript.js";
import type { ScribeNoteDraftField } from "../domain/clinical-scribe-transcript.js";
import type { RequestContext } from "../domain/patient.js";
import type { ClinicalScribeDoctorActor } from "./clinical-scribe-repository.js";

export interface ScribeWorkingNoteDraft {
  id: string;
  transcriptId: string;
  sessionId: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  formalState: "DRAFT_AI_GENERATED";
  draftOnly: true;
  fields: ScribeNoteDraftField[];
  generatorProvider: string;
  generatorModel: string;
  generatorModelVersion: string;
  originalTranscriptHash: string;
  version: number;
  createdAt: string;
}

export interface ClinicalScribeTranscriptLookupInput {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

export interface CreateClinicalScribeTranscriptInput extends ClinicalScribeTranscriptLookupInput {
  idempotencyKey: string;
  transcript: ScribeTranscript;
}

export interface UpdateClinicalScribeTranscriptInput extends ClinicalScribeTranscriptLookupInput {
  transcript: ScribeTranscript;
  auditAction: "SPEAKER_LABELED" | "SPAN_REVISED";
}

export interface SaveScribeWorkingNoteDraftInput extends ClinicalScribeTranscriptLookupInput {
  idempotencyKey: string;
  draft: ScribeWorkingNoteDraft;
}

export interface ClinicalScribeTranscriptRepository {
  findBySession(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeTranscript | undefined>;
  create(
    input: CreateClinicalScribeTranscriptInput,
  ): Promise<{ transcript: ScribeTranscript; replayed: boolean }>;
  update(input: UpdateClinicalScribeTranscriptInput): Promise<ScribeTranscript>;
  findNoteDraft(
    input: ClinicalScribeTranscriptLookupInput,
  ): Promise<ScribeWorkingNoteDraft | undefined>;
  saveNoteDraft(
    input: SaveScribeWorkingNoteDraftInput,
  ): Promise<{ draft: ScribeWorkingNoteDraft; replayed: boolean }>;
}
