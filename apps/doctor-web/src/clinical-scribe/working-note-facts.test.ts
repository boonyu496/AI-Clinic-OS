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
      sourceSessionId: "session-1",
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

  it("appends scribe facts without overwriting clinician-entered draft text", () => {
    expect(
      mergeScribeFactsIntoNote(
        { subjective: "医生已写主诉", objective: "" },
        {
          sourceSessionId: "session-2",
          subjective: "头痛、发热",
          objective: "咽红",
        },
      ),
    ).toMatchObject({
      subjective: "医生已写主诉\n头痛、发热",
      objective: "咽红",
      changed: true,
      filledFromScribe: true,
    });
  });

  it("does not append the same scribe segment twice", () => {
    expect(
      mergeScribeFactsIntoNote(
        { subjective: "咳嗽不舒服\n鼻塞咽痛", objective: "咽红" },
        {
          sourceSessionId: "session-3",
          subjective: "鼻塞咽痛",
          objective: "咽红",
        },
      ),
    ).toMatchObject({
      subjective: "咳嗽不舒服\n鼻塞咽痛",
      objective: "咽红",
      changed: false,
      filledFromScribe: false,
    });
  });

  it("drops placeholder scribe fields such as 未提供", () => {
    expect(
      scribeWorkingFactsFromDraft({
        ...draft,
        sessionId: "session-placeholder",
        fields: [
          {
            field: "CHIEF_COMPLAINT",
            text: "鼻塞咽痛",
            sourceSpanIds: ["span-1"],
            uncertaintyPreserved: true,
          },
          {
            field: "HISTORY_OF_PRESENT_ILLNESS",
            text: "未提供",
            sourceSpanIds: ["span-2"],
            uncertaintyPreserved: true,
          },
          {
            field: "EXAM",
            text: "未提及。",
            sourceSpanIds: ["span-3"],
            uncertaintyPreserved: true,
          },
        ],
      }),
    ).toEqual({
      sourceSessionId: "session-placeholder",
      subjective: "鼻塞咽痛",
    });
  });
});
