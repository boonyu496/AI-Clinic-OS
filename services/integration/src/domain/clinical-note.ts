import { z } from "zod";

export const scribeNoteSourceSchema = z.strictObject({
  sessionId: z.string().uuid(),
  draftId: z.string().uuid(),
  version: z.number().int().positive(),
});
export type ScribeNoteSource = z.infer<typeof scribeNoteSourceSchema>;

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
    scribeSources: z.array(scribeNoteSourceSchema).min(1).max(100).optional(),
  })
  .refine(
    ({ subjective, objective, assessment, plan }) =>
      Boolean(subjective || objective || assessment || plan),
    "至少填写一个病历段落。",
  );

export type NoteDraftInput = z.infer<typeof noteDraftInputSchema>;

export type NoteDraftStatus = "draft";
export type NoteReviewState = "not_submitted";

/**
 * ACI-0115 R1/R2/R6：确认与补正状态。
 * - "blocked"：尚未确认的草稿（既有语义，保持兼容）。
 * - "confirmed"：已经医生显式确认动作转为 CLINICIAN_CONFIRMED。
 * - "entered_in_error"：误录作废状态，原稿及前驱链保留，严禁二次修改或补正。
 */
export type NoteFormalState = "blocked" | "confirmed" | "entered_in_error";

export const noteCorrectionReasonCodeSchema = z.enum([
  "CLINICAL_CORRECTION",
  "TYPO_FIX",
  "SUPPLEMENTARY_INFO",
  "ENTERED_IN_ERROR",
]);

export type NoteCorrectionReasonCode = z.infer<
  typeof noteCorrectionReasonCodeSchema
>;

export const noteCorrectionInputSchema = z
  .strictObject({
    subjective: noteText("主诉与现病史").optional(),
    objective: noteText("客观检查").optional(),
    assessment: noteText("临床评估").optional(),
    plan: noteText("处置计划").optional(),
    reasonCode: noteCorrectionReasonCodeSchema,
    reasonDetail: z
      .string()
      .trim()
      .min(1, "补正说明不能为空。")
      .max(500, "补正说明不能超过 500 个字符。"),
    expectedRevisionNo: z.number().int().min(0),
  })
  .refine(
    (input) =>
      input.reasonCode === "ENTERED_IN_ERROR" ||
      Boolean(
        input.subjective || input.objective || input.assessment || input.plan,
      ),
    "除 ENTERED_IN_ERROR 误录作废外，至少填写一个病历段落。",
  );

export type NoteCorrectionInput = z.infer<typeof noteCorrectionInputSchema>;

export interface NoteDraftProvenance {
  sourceType: "manual";
  authorId: string;
  contentHash: string;
  updatedAt: string;
}

export interface EncounterNoteRevision {
  id: string;
  noteId: string;
  encounterId: string;
  patientId: string;
  revisionNo: number;
  predecessorRevisionId?: string;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  contentHash: string;
  /** 仅补正修订（revision_no >= 1）携带；原始确认快照无补正理由（R5）。 */
  reasonCode?: NoteCorrectionReasonCode;
  reasonDetail?: string;
  confirmedBy: string;
  createdAt: string;
}

export interface EncounterNoteDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: NoteDraftStatus;
  reviewState: NoteReviewState;
  formalState: NoteFormalState;
  /** 已确认时指向当前有效修订号；未确认为 undefined（R6）。 */
  confirmation?: { currentRevisionNo: number };
  version: number;
  authorId: string;
  provenance: NoteDraftProvenance;
  scribeSources?: ScribeNoteSource[];
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  updatedAt: string;
}
