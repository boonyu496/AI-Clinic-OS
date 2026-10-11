import { describe, expect, it } from "vitest";
import { mapLlmFields } from "./openai-compatible-note-draft-generator.js";

const input = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  transcriptId: "transcript-1",
  correlationId: "synthetic-only",
  spans: [
    {
      id: "span-1",
      speaker: "UNKNOWN" as const,
      text: "合成咳嗽两天，情况待核实。",
      uncertainty: "AMBIGUOUS" as const,
    },
  ],
};

describe("ACI-0362 empty output and UNKNOWN provenance", () => {
  it.each(
    [
      {},
      [],
      { chiefComplaint: null, exam: null, limitations: [] },
      { chiefComplaint: "  " },
      { chiefComplaint: { text: "合成" } },
      { chief_complaint: "合成" },
    ].map((payload) => ({ payload })),
  )(
    "does not turn unusable provider output %j into a successful draft",
    ({ payload }) => {
      expect(() => mapLlmFields(payload, input)).toThrowError(
        expect.objectContaining({
          code: "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        }),
      );
    },
  );
  it("keeps UNKNOWN spans as sources and marks uncertainty without inventing a speaker", () => {
    const fields = mapLlmFields(
      { chiefComplaint: "合成咳嗽两天，待核实。", exam: null, limitations: [] },
      input,
    );
    expect(fields[0]).toMatchObject({
      sourceSpanIds: ["span-1"],
      uncertaintyPreserved: true,
    });
    expect(input.spans[0].speaker).toBe("UNKNOWN");
  });
  it("abstains when no recognized source remains", () => {
    expect(() =>
      mapLlmFields(
        { chiefComplaint: "不可凭空提炼" },
        {
          ...input,
          spans: [{ ...input.spans[0], uncertainty: "UNRECOGNIZED" }],
        },
      ),
    ).toThrowError(
      expect.objectContaining({ code: "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT" }),
    );
  });
});
