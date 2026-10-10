import { describe, expect, it } from "vitest";
import {
  mergeScribeFactsIntoNote,
  scribeFieldLabel,
  scribeWorkingFactsFromDraft,
} from "./working-note-facts";

const draft = {
  id: "draft-1",
  sessionId: "session-1",
  encounterId: "encounter-1",
  formalState: "DRAFT_AI_GENERATED" as const,
  draftOnly: true as const,
  fields: [
    {
      field: "CHIEF_COMPLAINT",
      text: "头痛、发热",
      sourceSpanIds: ["span-1"],
      uncertaintyPreserved: true,
    },
    {
      field: "EXAM",
      text: "咽红",
      sourceSpanIds: ["span-2"],
      uncertaintyPreserved: false,
    },
  ],
  version: 1,
  createdAt: "2026-09-14T15:00:00.000Z",
};

describe("scribe working note facts", () => {
  it("maps working-layer fields into empty doctor draft segments", () => {
    expect(scribeFieldLabel("CHIEF_COMPLAINT")).toBe("主诉");
    expect(scribeWorkingFactsFromDraft(draft)).toEqual({
      subjective: "头痛、发热",
      objective: "咽红",
    });
    expect(
      mergeScribeFactsIntoNote(
        { subjective: "", objective: "" },
        { subjective: "头痛、发热", objective: "咽红" },
      ),
    ).toMatchObject({
      subjective: "头痛、发热",
      objective: "咽红",
      changed: true,
      filledFromScribe: true,
    });
  });

  it("does not overwrite clinician-entered draft text", () => {
    expect(
      mergeScribeFactsIntoNote(
        { subjective: "医生已写主诉", objective: "" },
        { subjective: "头痛、发热", objective: "咽红" },
      ),
    ).toMatchObject({
      subjective: "医生已写主诉",
      objective: "咽红",
      changed: true,
      filledFromScribe: true,
    });
  });

  it("does not turn whitespace-only extracted fields into a clinical fact or fill", () => {
    expect(
      scribeWorkingFactsFromDraft({
        ...draft,
        fields: draft.fields.map((field) => ({ ...field, text: " \n " })),
      }),
    ).toEqual({});
    expect(
      mergeScribeFactsIntoNote(
        { subjective: "", objective: "" },
        { subjective: "  ", objective: "\n" },
      ),
    ).toMatchObject({ changed: false, filledFromScribe: false });
  });
});

it("ACI0359 appends reviewed continuation facts while preserving the first segment and clinician edits", () => {
  const current = { subjective: "第一段与医生补充", objective: "原查体" };
  const result = mergeScribeFactsIntoNote(
    current,
    { subjective: "续问诊补充", objective: "新查体" },
    "APPEND",
  );
  expect(result).toMatchObject({
    subjective: "第一段与医生补充\n\n续问诊补充",
    objective: "原查体\n\n新查体",
    changed: true,
    filledFromScribe: true,
  });
  expect(
    mergeScribeFactsIntoNote(
      result,
      { subjective: "续问诊补充", objective: "新查体" },
      "APPEND",
    ).changed,
  ).toBe(false);
});
