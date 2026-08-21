import { z } from "zod";

const noteText = (field: string) =>
  z
    .string({ error: `${field}为必填项。` })
    .trim()
    .min(1, `${field}不能为空。`)
    .max(8_000, `${field}不能超过 8000 个字符。`);

export const noteDraftInputSchema = z
  .strictObject({
    subjective: noteText("主诉与现病史").optional(),
    objective: noteText("客观检查").optional(),
    assessment: noteText("临床评估").optional(),
    plan: noteText("处置计划").optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine(
    ({ subjective, objective, assessment, plan }) =>
      Boolean(subjective || objective || assessment || plan),
    "至少填写一个病历段落。",
  );

export type NoteDraftInput = z.infer<typeof noteDraftInputSchema>;

export type NoteDraftStatus = "draft";
export type NoteReviewState = "not_submitted";

export interface NoteDraftProvenance {
  sourceType: "manual";
  authorId: string;
  contentHash: string;
  updatedAt: string;
}

export interface EncounterNoteDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: NoteDraftStatus;
  reviewState: NoteReviewState;
  formalState: "blocked";
  version: number;
  authorId: string;
  provenance: NoteDraftProvenance;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  updatedAt: string;
}
