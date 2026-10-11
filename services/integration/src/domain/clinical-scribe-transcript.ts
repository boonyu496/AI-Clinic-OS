import type { AsrBatchTranscriptionResult } from "../ports/asr-batch-transcription-provider.js";

export type SpeakerLabel = "DOCTOR" | "PATIENT" | "UNKNOWN";

export type TranscriptSpanReviewStatus = "UNREVIEWED" | "LABELED" | "REVISED";

export const scribeNoteDraftFields = [
  "CHIEF_COMPLAINT",
  "HISTORY_OF_PRESENT_ILLNESS",
  "PAST_MEDICAL_HISTORY",
  "ALLERGY",
  "MEDICATION_HISTORY",
  "EXAM",
] as const;

export type ScribeNoteDraftFieldName = (typeof scribeNoteDraftFields)[number];

const prohibitedDraftFields = new Set([
  "DIAGNOSIS",
  "ASSESSMENT",
  "PLAN",
  "PRESCRIPTION",
  "MEDICATION",
  "DOSE",
  "TREATMENT",
  "RECOMMENDATION",
]);

export interface TranscriptSpan {
  id: string;
  startMs: number;
  endMs: number;
  originalText: string;
  revisedText: string;
  speaker: SpeakerLabel;
  speakerLabeledByClinician: boolean;
  asrConfidence: number;
  uncertainty: AsrBatchTranscriptionResult["segments"][number]["uncertainty"];
  reviewStatus: TranscriptSpanReviewStatus;
}

export interface ScribeTranscript {
  id: string;
  sessionId: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  version: number;
  provider: string;
  model: string;
  modelVersion: string;
  language: string;
  spans: TranscriptSpan[];
  createdAt: string;
  updatedAt: string;
}

export interface ScribeNoteDraftField {
  field: ScribeNoteDraftFieldName;
  text: string;
  sourceSpanIds: string[];
  uncertaintyPreserved: boolean;
}

export interface ScribeNoteDraftCandidate {
  formalState: "DRAFT_AI_GENERATED";
  draftOnly: true;
  fields: ScribeNoteDraftField[];
}

export class ClinicalScribeTranscriptDomainError extends Error {
  constructor(
    readonly code:
      | "TRANSCRIPT_VERSION_CONFLICT"
      | "TRANSCRIPT_SPAN_NOT_FOUND"
      | "TRANSCRIPT_REVISION_INVALID"
      | "SCRIBE_NOTE_DRAFT_NOT_WORKING_LAYER"
      | "SCRIBE_NOTE_DRAFT_FIELD_FORBIDDEN"
      | "SCRIBE_NOTE_DRAFT_EMPTY"
      | "SCRIBE_NOTE_DRAFT_SOURCE_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "ClinicalScribeTranscriptDomainError";
  }
}

export function createTranscriptFromAsrResult(input: {
  id: string;
  sessionId: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  result: AsrBatchTranscriptionResult;
  occurredAt: string;
  newSpanId: (index: number) => string;
}): ScribeTranscript {
  return {
    id: input.id,
    sessionId: input.sessionId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    encounterId: input.encounterId,
    version: 1,
    provider: input.result.provider,
    model: input.result.model,
    modelVersion: input.result.modelVersion,
    language: input.result.language,
    spans: input.result.segments.map((segment, index) => ({
      id: input.newSpanId(index),
      startMs: segment.startMs,
      endMs: segment.endMs,
      originalText: segment.text,
      revisedText: segment.text,
      speaker: "UNKNOWN",
      speakerLabeledByClinician: false,
      asrConfidence: segment.confidence,
      uncertainty: segment.uncertainty,
      reviewStatus: "UNREVIEWED",
    })),
    createdAt: input.occurredAt,
    updatedAt: input.occurredAt,
  };
}

function requireCurrentVersion(
  transcript: ScribeTranscript,
  expectedVersion: number,
): void {
  if (transcript.version !== expectedVersion) {
    throw new ClinicalScribeTranscriptDomainError(
      "TRANSCRIPT_VERSION_CONFLICT",
      "转写已更新，请刷新后重试。",
    );
  }
}

function replaceSpan(
  transcript: ScribeTranscript,
  spanId: string,
  expectedVersion: number,
  occurredAt: string,
  update: (span: TranscriptSpan) => TranscriptSpan,
): ScribeTranscript {
  requireCurrentVersion(transcript, expectedVersion);
  const index = transcript.spans.findIndex((span) => span.id === spanId);
  if (index < 0) {
    throw new ClinicalScribeTranscriptDomainError(
      "TRANSCRIPT_SPAN_NOT_FOUND",
      "未找到要标注或修订的转写片段。",
    );
  }
  const spans = transcript.spans.map((span, spanIndex) =>
    spanIndex === index ? update(span) : span,
  );
  return {
    ...transcript,
    spans,
    version: transcript.version + 1,
    updatedAt: occurredAt,
  };
}

export function labelTranscriptSpeaker(
  transcript: ScribeTranscript,
  input: {
    spanId: string;
    speaker: SpeakerLabel;
    expectedVersion: number;
    occurredAt: string;
  },
): ScribeTranscript {
  return replaceSpan(
    transcript,
    input.spanId,
    input.expectedVersion,
    input.occurredAt,
    (span) => ({
      ...span,
      speaker: input.speaker,
      speakerLabeledByClinician: true,
      reviewStatus: span.reviewStatus === "REVISED" ? "REVISED" : "LABELED",
    }),
  );
}

export function reviseTranscriptSpan(
  transcript: ScribeTranscript,
  input: {
    spanId: string;
    revisedText: string;
    expectedVersion: number;
    occurredAt: string;
  },
): ScribeTranscript {
  const revisedText = input.revisedText.trim();
  if (!revisedText) {
    throw new ClinicalScribeTranscriptDomainError(
      "TRANSCRIPT_REVISION_INVALID",
      "修订文本不能为空。",
    );
  }
  return replaceSpan(
    transcript,
    input.spanId,
    input.expectedVersion,
    input.occurredAt,
    (span) => ({
      ...span,
      originalText: span.originalText,
      revisedText,
      asrConfidence: span.asrConfidence,
      uncertainty: span.uncertainty,
      reviewStatus: "REVISED",
    }),
  );
}

export function validateScribeNoteDraftCandidate(
  transcript: ScribeTranscript,
  candidate: {
    formalState: string;
    draftOnly: boolean;
    fields: Array<{
      field: string;
      text: string;
      sourceSpanIds: string[];
      uncertaintyPreserved: boolean;
    }>;
  },
): ScribeNoteDraftCandidate {
  if (candidate.formalState !== "DRAFT_AI_GENERATED" || !candidate.draftOnly) {
    throw new ClinicalScribeTranscriptDomainError(
      "SCRIBE_NOTE_DRAFT_NOT_WORKING_LAYER",
      "AI 病历只能作为 DRAFT_AI_GENERATED 工作层草稿。",
    );
  }
  if (!Array.isArray(candidate.fields) || !candidate.fields.length) {
    throw new ClinicalScribeTranscriptDomainError(
      "SCRIBE_NOTE_DRAFT_EMPTY",
      "未提炼到可用病历事实。转写仍可核对，请继续手工病历或明确重试提炼。",
    );
  }
  const spanIds = new Set(
    transcript.spans
      .filter(
        (span) =>
          span.uncertainty !== "UNRECOGNIZED" && span.revisedText.trim(),
      )
      .map((span) => span.id),
  );
  const fields: ScribeNoteDraftField[] = candidate.fields.map((field) => {
    if (prohibitedDraftFields.has(field.field)) {
      throw new ClinicalScribeTranscriptDomainError(
        "SCRIBE_NOTE_DRAFT_FIELD_FORBIDDEN",
        "AI 草稿不得包含诊断、处方或治疗决定字段。",
      );
    }
    if (
      !scribeNoteDraftFields.includes(field.field as ScribeNoteDraftFieldName)
    ) {
      throw new ClinicalScribeTranscriptDomainError(
        "SCRIBE_NOTE_DRAFT_FIELD_FORBIDDEN",
        "AI 草稿字段不在允许的工作层范围内。",
      );
    }
    if (!field.text.trim()) {
      throw new ClinicalScribeTranscriptDomainError(
        "SCRIBE_NOTE_DRAFT_EMPTY",
        "提炼字段为空，请核对转写后继续手工病历。",
      );
    }
    if (
      !field.sourceSpanIds.length ||
      field.sourceSpanIds.some((id) => !spanIds.has(id))
    ) {
      throw new ClinicalScribeTranscriptDomainError(
        "SCRIBE_NOTE_DRAFT_SOURCE_INVALID",
        "AI 草稿必须引用当前转写中的原文片段。",
      );
    }
    return {
      field: field.field as ScribeNoteDraftFieldName,
      text: field.text,
      sourceSpanIds: field.sourceSpanIds,
      uncertaintyPreserved:
        field.uncertaintyPreserved ||
        transcript.spans.some(
          (span) =>
            field.sourceSpanIds.includes(span.id) &&
            (span.speaker === "UNKNOWN" || span.uncertainty !== "NONE"),
        ),
    };
  });
  return {
    formalState: "DRAFT_AI_GENERATED",
    draftOnly: true,
    fields,
  };
}
