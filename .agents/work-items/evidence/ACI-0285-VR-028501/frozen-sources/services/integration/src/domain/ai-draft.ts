import { z } from "zod";

const clinicalText = (name: string) =>
  z
    .string()
    .trim()
    .min(1, `${name}不能为空。`)
    .max(8_000, `${name}不能超过 8000 个字符。`);

export const aiDraftCandidateSchema = z
  .strictObject({
    schemaVersion: z.literal("ai-note-draft-v1"),
    // Some compliant JSON-object model responses omit fields whose value is
    // null. Normalize those omissions server-side while preserving strict
    // rejection of any unapproved field names.
    subjective: clinicalText("主诉与现病史")
      .nullable()
      .optional()
      .default(null),
    objective: clinicalText("客观检查").nullable().optional().default(null),
    limitations: z.array(z.string().trim().min(1).max(500)).max(20),
  })
  .refine(
    (candidate) => Boolean(candidate.subjective || candidate.objective),
    "AI 候选至少需要包含一段事实性病历整理内容。",
  );

export type AiDraftCandidate = z.infer<typeof aiDraftCandidateSchema>;

export const aiDraftGenerateInputSchema = z.strictObject({
  syntheticNarrative: z
    .string()
    .trim()
    .min(1, "合成测试叙述不能为空。")
    .max(8_000, "合成测试叙述不能超过 8000 个字符。")
    .refine(
      (value) => value.startsWith("Synthetic test only:"),
      "本阶段只允许以 Synthetic test only: 开头的合成测试数据。",
    ),
});

export type AiDraftGenerateInput = z.infer<typeof aiDraftGenerateInputSchema>;

export const aiReviewActionSchema = z.enum([
  "ACCEPTED",
  "MODIFIED",
  "REJECTED",
]);
export type AiReviewAction = z.infer<typeof aiReviewActionSchema>;

export const aiDraftReviewInputSchema = z.strictObject({
  action: aiReviewActionSchema,
  expectedDraftVersion: z.number().int().min(1),
  reasonCode: z.string().trim().min(1).max(100).optional(),
  modifiedCandidate: aiDraftCandidateSchema.optional(),
});

export type AiDraftReviewInput = z.infer<typeof aiDraftReviewInputSchema>;

export type AiRunStatus =
  | "PENDING"
  | "SUCCEEDED"
  | "FAILED"
  | "TIMEOUT"
  | "RATE_LIMITED"
  | "INVALID_OUTPUT";

export interface AiRun {
  id: string;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  doctorId: string;
  provider: "deepseek";
  model: string;
  promptVersion: "ai-note-structuring-v1";
  requestHash: string;
  responseHash?: string;
  status: AiRunStatus;
  correlationId: string;
  createdAt: string;
  completedAt?: string;
  latencyMs?: number;
}

export interface AiDraft {
  id: string;
  aiRunId: string;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  doctorId: string;
  version: 1;
  candidate: AiDraftCandidate;
  candidateHash: string;
  source: "DEEPSEEK";
  reviewState: "PENDING_REVIEW" | AiReviewAction;
  draftOnly: true;
  formalState: "blocked";
  createdAt: string;
  reviewedAt?: string;
}

export interface AiReviewEvent {
  id: string;
  aiDraftId: string;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: "DOCTOR";
  action: AiReviewAction | "APPLIED_TO_NOTE_DRAFT";
  reasonCode?: string;
  beforeHash: string;
  afterHash?: string;
  resultingNoteId?: string;
  resultingNoteVersion?: number;
  resultingNoteHash?: string;
  correlationId: string;
  createdAt: string;
}

export const prohibitedAiFieldNames = new Set([
  "assessment",
  "diagnosis",
  "differentialDiagnosis",
  "medication",
  "dose",
  "treatment",
  "plan",
  "prescription",
  "recommendation",
  "riskScore",
]);

export function containsProhibitedAiFields(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.keys(value).some((key) => prohibitedAiFieldNames.has(key));
}

export function assertReviewInputConsistency(input: AiDraftReviewInput): void {
  if (input.action === "MODIFIED" && !input.modifiedCandidate) {
    throw new Error("MODIFIED review requires modifiedCandidate.");
  }
  if (input.action !== "MODIFIED" && input.modifiedCandidate) {
    throw new Error("Only MODIFIED review may include modifiedCandidate.");
  }
  if (input.action === "REJECTED" && !input.reasonCode) {
    throw new Error("REJECTED review requires reasonCode.");
  }
}
