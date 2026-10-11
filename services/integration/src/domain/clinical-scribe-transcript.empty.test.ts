import { describe, expect, it } from "vitest";
import {
  createTranscriptFromAsrResult,
  validateScribeNoteDraftCandidate,
} from "./clinical-scribe-transcript.js";

const transcript = createTranscriptFromAsrResult({
  id: "transcript-1",
  sessionId: "session-1",
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  occurredAt: "2026-10-11T00:00:00Z",
  newSpanId: () => "span-1",
  result: {
    provider: "SYNTHETIC_TEST_ONLY",
    model: "fixture",
    modelVersion: "1",
    language: "zh-CN",
    segments: [
      {
        startMs: 0,
        endMs: 1000,
        text: "合成待核实内容",
        confidence: 0.5,
        uncertainty: "AMBIGUOUS",
      },
    ],
  },
});
const field = {
  field: "CHIEF_COMPLAINT",
  text: "合成待核实内容",
  sourceSpanIds: ["span-1"],
  uncertaintyPreserved: false,
};
const candidate = {
  formalState: "DRAFT_AI_GENERATED",
  draftOnly: true,
  fields: [field],
};
describe("ACI-0362 working draft invariants", () => {
  it.each([{ fields: [] }, { fields: [{ ...field, text: "  " }] }])(
    "rejects empty fields or blank facts before persistence",
    ({ fields }) => {
      expect(() =>
        validateScribeNoteDraftCandidate(transcript, { ...candidate, fields }),
      ).toThrowError(
        expect.objectContaining({ code: "SCRIBE_NOTE_DRAFT_EMPTY" }),
      );
    },
  );
  it("rejects text without current source evidence", () => {
    expect(() =>
      validateScribeNoteDraftCandidate(transcript, {
        ...candidate,
        fields: [{ ...field, sourceSpanIds: [] }],
      }),
    ).toThrowError(
      expect.objectContaining({ code: "SCRIBE_NOTE_DRAFT_SOURCE_INVALID" }),
    );
  });
  it("does not launder uncertain/unknown sources through a provider false flag", () => {
    expect(
      validateScribeNoteDraftCandidate(transcript, candidate).fields[0]
        ?.uncertaintyPreserved,
    ).toBe(true);
  });
});
