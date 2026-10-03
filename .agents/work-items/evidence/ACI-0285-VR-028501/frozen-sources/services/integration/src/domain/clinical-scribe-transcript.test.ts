import { describe, expect, it } from "vitest";
import type { AsrBatchTranscriptionResult } from "../ports/asr-batch-transcription-provider.js";
import {
  ClinicalScribeTranscriptDomainError,
  createTranscriptFromAsrResult,
  labelTranscriptSpeaker,
  reviseTranscriptSpan,
  validateScribeNoteDraftCandidate,
} from "./clinical-scribe-transcript.js";

const asrResult: AsrBatchTranscriptionResult = {
  provider: "SYNTHETIC_TEST_ONLY",
  model: "synthetic-contract-fixture",
  modelVersion: "1",
  language: "zh-CN",
  segments: [
    {
      startMs: 0,
      endMs: 1_500,
      text: "患者陈述合成测试内容。",
      confidence: 0.96,
      uncertainty: "NONE",
    },
    {
      startMs: 1_500,
      endMs: 4_000,
      text: "药名听辨不确定，需人工核对。",
      confidence: 0.42,
      uncertainty: "LOW_CONFIDENCE",
    },
  ],
};

describe("clinical scribe transcript working layer", () => {
  it("ingests ASR segments as UNKNOWN without guessing doctor or patient", () => {
    const transcript = createTranscriptFromAsrResult({
      id: "transcript-1",
      sessionId: "session-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "enc-1",
      result: asrResult,
      occurredAt: "2026-09-07T02:00:00.000Z",
      newSpanId: (index) => `span-${index + 1}`,
    });

    expect(transcript.spans.map((span) => span.speaker)).toEqual([
      "UNKNOWN",
      "UNKNOWN",
    ]);
    expect(
      transcript.spans.every((span) => !span.speakerLabeledByClinician),
    ).toBe(true);
    expect(transcript.spans[1]).toMatchObject({
      originalText: "药名听辨不确定，需人工核对。",
      revisedText: "药名听辨不确定，需人工核对。",
      asrConfidence: 0.42,
      uncertainty: "LOW_CONFIDENCE",
    });
  });

  it("labels a speaker only through an explicit clinician action", () => {
    const transcript = createTranscriptFromAsrResult({
      id: "transcript-1",
      sessionId: "session-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "enc-1",
      result: asrResult,
      occurredAt: "2026-09-07T02:00:00.000Z",
      newSpanId: (index) => `span-${index + 1}`,
    });

    const labeled = labelTranscriptSpeaker(transcript, {
      spanId: "span-1",
      speaker: "PATIENT",
      expectedVersion: 1,
      occurredAt: "2026-09-07T02:01:00.000Z",
    });

    expect(labeled.version).toBe(2);
    expect(labeled.spans[0]).toMatchObject({
      speaker: "PATIENT",
      speakerLabeledByClinician: true,
      originalText: "患者陈述合成测试内容。",
    });
    expect(labeled.spans[1]?.speaker).toBe("UNKNOWN");
  });

  it("preserves original text and uncertainty when a span is revised", () => {
    const transcript = createTranscriptFromAsrResult({
      id: "transcript-1",
      sessionId: "session-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "enc-1",
      result: asrResult,
      occurredAt: "2026-09-07T02:00:00.000Z",
      newSpanId: (index) => `span-${index + 1}`,
    });

    const revised = reviseTranscriptSpan(transcript, {
      spanId: "span-2",
      revisedText: "药名待人工核对，剂量未听清。",
      expectedVersion: 1,
      occurredAt: "2026-09-07T02:02:00.000Z",
    });

    expect(revised.spans[1]).toMatchObject({
      originalText: "药名听辨不确定，需人工核对。",
      revisedText: "药名待人工核对，剂量未听清。",
      uncertainty: "LOW_CONFIDENCE",
      asrConfidence: 0.42,
      reviewStatus: "REVISED",
    });
  });

  it("rejects a draft candidate that would confirm or invent formal clinical acts", () => {
    const transcript = createTranscriptFromAsrResult({
      id: "transcript-1",
      sessionId: "session-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      encounterId: "enc-1",
      result: asrResult,
      occurredAt: "2026-09-07T02:00:00.000Z",
      newSpanId: (index) => `span-${index + 1}`,
    });

    expect(() =>
      validateScribeNoteDraftCandidate(transcript, {
        formalState: "CLINICIAN_CONFIRMED",
        draftOnly: true,
        fields: [],
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "SCRIBE_NOTE_DRAFT_NOT_WORKING_LAYER",
      }),
    );

    expect(() =>
      validateScribeNoteDraftCandidate(transcript, {
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        fields: [
          {
            field: "DIAGNOSIS",
            text: "高血压",
            sourceSpanIds: ["span-1"],
            uncertaintyPreserved: false,
          },
        ],
      }),
    ).toThrow(ClinicalScribeTranscriptDomainError);
  });
});
