import { z } from "zod";

const requiredText = (field: string, maximum: number) =>
  z
    .string({ error: `${field}为必填项。` })
    .trim()
    .min(1, `${field}不能为空。`)
    .max(maximum, `${field}不能超过 ${maximum} 个字符。`);

const optionalText = (field: string, maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum, `${field}不能超过 ${maximum} 个字符。`)
    .optional()
    .transform((value) => value || undefined);

export const diagnosisDraftInputSchema = z
  .object({
    display: requiredText("诊断", 500),
    code: optionalText("诊断编码", 64),
    codingSystem: z
      .string()
      .trim()
      .url("编码系统必须是 URI。")
      .max(256, "编码系统不能超过 256 个字符。")
      .optional()
      .transform((value) => value || undefined),
    comment: optionalText("诊断备注", 1_000),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.code) !== Boolean(value.codingSystem)) {
      context.addIssue({
        code: "custom",
        message: "诊断编码和编码系统必须同时填写；未编码诊断请两者均留空。",
        path: value.code ? ["codingSystem"] : ["code"],
      });
    }
  });

export type DiagnosisDraftInput = z.infer<typeof diagnosisDraftInputSchema>;

/**
 * 诊断草稿只属于受范围保护的 working layer，不能作为 FHIR Condition 或已确认临床事实使用。
 */
export interface DiagnosisDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  version: number;
  authorId: string;
  display: string;
  code?: string;
  codingSystem?: string;
  comment?: string;
  updatedAt: string;
}

export const FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED =
  "FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED" as const;

export interface FormalDiagnosisConfirmationGate {
  state: typeof FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED;
  message: string;
}
