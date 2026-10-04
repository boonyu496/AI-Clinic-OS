import { createHash } from "node:crypto";
import { z } from "zod";
import {
  clinicalDispensingUnits,
  clinicalStrengthUnits,
  decimalAmountSchema,
} from "./drug-dose.js";
import type { DrugDoseProfile } from "./drug-dose.js";
import {
  dailyDoseMultipliers,
  prescriptionFrequencies,
  prescriptionRoutes,
  type PrescriptionSafetyEvaluation,
  type SafetyOverallOutcome,
} from "./prescription-safety.js";
import type { SafetyFactSnapshot } from "./safety-fact-snapshot.js";

export const prescriptionDraftStatuses = [
  "DRAFT",
  "DRAFT_AI_GENERATED",
  "SIGNED",
  "DECLINED",
] as const;

export type PrescriptionDraftStatus =
  (typeof prescriptionDraftStatuses)[number];

export const prescriptionSourceTypes = ["manual", "AI_GENERATED"] as const;
export type PrescriptionSourceType = (typeof prescriptionSourceTypes)[number];

export const prescriptionDeclineReasonCodes = [
  "CLINICAL_NOT_INDICATED",
  "PATIENT_DECLINED",
  "SAFETY_CONCERN",
  "INCOMPLETE_PATIENT_CONTEXT",
  "WRONG_PATIENT_OR_ENCOUNTER",
  "DUPLICATE_THERAPY",
  "OTHER_REQUIRES_TEXT",
] as const;

export type PrescriptionDeclineReasonCode =
  (typeof prescriptionDeclineReasonCodes)[number];

export const prescriptionSignAcknowledgmentCodes = [
  "SAFETY_INCOMPLETE_ACKNOWLEDGED",
] as const;

export type PrescriptionSignAcknowledgmentCode =
  (typeof prescriptionSignAcknowledgmentCodes)[number];

export const prescriptionUiCopy = {
  draftStatus: "处方草稿（非正式处方）",
  aiDraftStatus: "AI 处方候选（非正式，须医生签署）",
  signedStatus: "已签署正式处方",
  declinedStatus: "医生已拒绝签署",
  saveAction: "保存处方草稿",
  evaluateAction: "运行安全检查",
  signAction: "签署正式处方",
  declineAction: "拒绝签署",
  signConfirmPrompt:
    "签署后将成为正式处方医嘱。此操作不能由保存、安全检查、护士或 AI 完成。请确认这是您本人的签方。",
  blockedCannotSign: "安全检查已阻断，不能签署。当前不允许覆盖阻断结果。",
  abstainAckRequired:
    "安全检查未完成或规则不足。签署不代表安全通过。若仍要签署，必须选择「已知晓检查未完成」并填写说明。",
  drugNotCoveredAckRequired:
    "该药品暂未纳入基层核心安全规则库，请核对纸质说明书。签署不代表安全通过。若仍要签署，必须填写人工知情理由。",
  evaluationPass:
    "核心安全规则已覆盖且未发现禁忌或超量。仍须医生本人显式签署，检查结果不能替代医师判断。",
  evaluationBlocked: "安全检查已阻断，不能签署。",
  evaluationAbstained: "安全检查未完成或规则不足。签署不代表安全通过。",
  nurseCannotSign: "护士不能签署处方。",
  adminCannotSign: "诊所管理员不能签署处方。",
  aiCannotSign: "AI 不能签署处方。",
  qualificationRequired: "签署处方需要有效医师资格。",
  printAction: "打印正式处方",
  previewAction: "预览正式处方",
} as const;

export const prescriptionLineWriteSchema = z.object({
  lineId: z.string().min(1).max(64),
  catalogItemId: z.string().uuid(),
  drugCode: z.string().min(1).max(64),
  drugDisplayName: z.string().min(1).max(256),
  allergenCodes: z.array(z.string().min(1).max(64)).default([]),
  doseAmount: decimalAmountSchema,
  doseUnit: z.enum(clinicalStrengthUnits),
  route: z.enum(prescriptionRoutes),
  frequency: z.enum(prescriptionFrequencies),
  durationDays: decimalAmountSchema,
  totalQuantity: decimalAmountSchema,
  dispensingUnit: z.enum(clinicalDispensingUnits),
});

export type PrescriptionLineWrite = z.infer<typeof prescriptionLineWriteSchema>;

export const prescriptionLineInputSchema = prescriptionLineWriteSchema.extend({
  doseUnitLabel: z.string().trim().min(1).max(32),
  routeLabel: z.string().trim().min(1).max(32),
  frequencyLabel: z.string().trim().min(1).max(32),
  dispensingUnitLabel: z.string().trim().min(1).max(32),
});

export type PrescriptionLineInput = z.infer<typeof prescriptionLineInputSchema>;

export const prescriptionCopiedFromSchema = z.strictObject({
  encounterId: z.string().trim().min(1).max(128),
  prescriptionId: z.string().trim().min(1).max(128),
  version: z.number().int().min(1),
});

export type PrescriptionCopiedFrom = z.infer<
  typeof prescriptionCopiedFromSchema
>;

export const prescriptionDraftWriteSchema = z.strictObject({
  lines: z.array(prescriptionLineWriteSchema).min(1).max(20),
  sourceType: z.enum(prescriptionSourceTypes).default("manual"),
  expectedVersion: z.number().int().min(1).optional(),
  copiedFrom: prescriptionCopiedFromSchema.nullable().optional(),
});

export type PrescriptionDraftWrite = z.infer<
  typeof prescriptionDraftWriteSchema
>;

export const prescriptionDraftInputSchema = z.strictObject({
  lines: z.array(prescriptionLineInputSchema).min(1).max(20),
  sourceType: z.enum(prescriptionSourceTypes).default("manual"),
  expectedVersion: z.number().int().min(1).optional(),
  copiedFrom: prescriptionCopiedFromSchema.nullable().optional(),
});

export type PrescriptionDraftInput = z.infer<
  typeof prescriptionDraftInputSchema
>;

export const prescriptionDeclineInputSchema = z
  .strictObject({
    reasonCode: z.enum(prescriptionDeclineReasonCodes),
    reasonDetail: z.string().trim().min(1).max(500).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reasonCode === "OTHER_REQUIRES_TEXT" && !value.reasonDetail) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "选择其他原因时必须填写说明。",
        path: ["reasonDetail"],
      });
    }
  });

export type PrescriptionDeclineInput = z.infer<
  typeof prescriptionDeclineInputSchema
>;

export const prescriptionSignInputSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).optional(),
  acknowledgmentCode: z.enum(prescriptionSignAcknowledgmentCodes).optional(),
  acknowledgmentText: z.string().trim().min(1).max(500).optional(),
});

export type PrescriptionSignInput = z.infer<typeof prescriptionSignInputSchema>;

export interface BoundSafetyEvaluation {
  overallOutcome: SafetyOverallOutcome;
  contentHash: string;
  resultHash: string;
  rulePackId: string;
  rulePackVersion: string;
  rulePackContentHash: string;
  evaluatedAt: string;
  snapshotHash?: string;
  snapshot?: SafetyFactSnapshot;
}

export interface PrescriptionDraftProvenance {
  sourceType: PrescriptionSourceType;
  authorId: string;
  contentHash: string;
  updatedAt: string;
  originalAiSnapshotHash?: string;
  copiedFrom?: PrescriptionCopiedFrom;
}

export interface PrescriptionDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: PrescriptionDraftStatus;
  version: number;
  authorId: string;
  lines: PrescriptionLineInput[];
  provenance: PrescriptionDraftProvenance;
  boundSafety?: BoundSafetyEvaluation;
  signedAt?: string;
  signedBy?: string;
  medicationRequestIds?: string[];
  declineReasonCode?: PrescriptionDeclineReasonCode;
  declineReasonDetail?: string;
  uiCopy: typeof prescriptionUiCopy;
  signGate: PrescriptionSignGate;
  updatedAt: string;
}

export type PrescriptionSignDenyCode =
  | "ALREADY_SIGNED"
  | "ALREADY_DECLINED"
  | "SAFETY_EVALUATION_MISSING_OR_STALE"
  | "SAFETY_BLOCKED_NO_OVERRIDE"
  | "SAFETY_INCOMPLETE_ACK_REQUIRED"
  | "DRAFT_INCOMPLETE"
  | "PRESCRIPTION_QUANTITY_MISMATCH"
  | "PRACTITIONER_NAME_REQUIRED"
  | "ALLERGY_CONFLICT_BLOCKED";

export type PrescriptionSignGate =
  | { allowed: true; code: "READY_TO_SIGN"; message: string }
  | {
      allowed: false;
      code: PrescriptionSignDenyCode;
      message: string;
    };

export function copiedFromRejection(input: {
  currentEncounterId: string;
  copiedFrom: PrescriptionCopiedFrom;
  source:
    | Pick<PrescriptionDraft, "id" | "encounterId" | "status" | "version">
    | undefined;
}): { code: "PRESCRIPTION_COPY_SOURCE_INVALID"; message: string } | undefined {
  if (input.copiedFrom.encounterId === input.currentEncounterId) {
    return {
      code: "PRESCRIPTION_COPY_SOURCE_INVALID",
      message: "不能把当前就诊的处方当作历史来源保存。",
    };
  }
  if (!input.source || input.source.status !== "SIGNED") {
    return {
      code: "PRESCRIPTION_COPY_SOURCE_INVALID",
      message: "只能把本患者已签署处方记为复制来源。",
    };
  }
  if (
    input.source.encounterId !== input.copiedFrom.encounterId ||
    input.source.id !== input.copiedFrom.prescriptionId ||
    input.source.version !== input.copiedFrom.version
  ) {
    return {
      code: "PRESCRIPTION_COPY_SOURCE_INVALID",
      message: "复制来源与已签署处方不一致。",
    };
  }
  return undefined;
}

export function prescriptionContentHash(
  lines: readonly PrescriptionLineInput[],
): string {
  return createHash("sha256").update(JSON.stringify(lines)).digest("hex");
}

export function safetyResultHash(
  evaluation: Pick<PrescriptionSafetyEvaluation, "overallOutcome" | "findings">,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        overallOutcome: evaluation.overallOutcome,
        findings: evaluation.findings.map(
          (item) => `${item.checkKind}:${item.outcome}:${item.code}`,
        ),
      }),
    )
    .digest("hex");
}

export function statusUiLabel(status: PrescriptionDraftStatus): string {
  if (status === "SIGNED") return prescriptionUiCopy.signedStatus;
  if (status === "DECLINED") return prescriptionUiCopy.declinedStatus;
  if (status === "DRAFT_AI_GENERATED") return prescriptionUiCopy.aiDraftStatus;
  return prescriptionUiCopy.draftStatus;
}

export function calculateExpectedLineQuantity(
  line: {
    doseAmount?: string;
    doseUnit?: string;
    dispensingUnit?: string;
    frequency?: (typeof prescriptionFrequencies)[number];
    durationDays?: string;
  },
  profile?: DrugDoseProfile,
): string | null {
  if (!line.doseAmount || !line.frequency || !line.durationDays) return null;
  if (line.frequency === "prn") return null;
  const multiplier = dailyDoseMultipliers[line.frequency];
  if (multiplier === undefined) return null;
  const decimal = (value: string) => {
    const match = value.match(/^(\d+)(?:\.(\d{1,6}))?$/);
    return match?.[1]
      ? {
          digits: BigInt(`${match[1]}${match[2] ?? ""}`),
          scale: (match[2] ?? "").length,
        }
      : null;
  };
  const dose = decimal(line.doseAmount);
  const days = decimal(line.durationDays);
  if (!dose || !days || dose.digits <= 0n || days.digits <= 0n) return null;
  let strength = { digits: 1n, scale: 0 };
  let doseFactor = 1n;
  let strengthFactor = 1n;
  if (line.doseUnit !== line.dispensingUnit) {
    if (!profile || profile.dispensingUnit !== line.dispensingUnit) return null;
    const parsedStrength = decimal(profile.strengthAmount);
    if (!parsedStrength || parsedStrength.digits <= 0n) return null;
    strength = parsedStrength;
    const factors: Record<string, bigint> = { mcg: 1n, mg: 1000n, g: 1000000n };
    if (line.doseUnit !== profile.strengthUnit) {
      doseFactor = factors[line.doseUnit ?? ""] ?? 0n;
      strengthFactor = factors[profile.strengthUnit] ?? 0n;
      if (!doseFactor || !strengthFactor) return null;
    }
  }
  const numerator =
    dose.digits *
    days.digits *
    BigInt(multiplier) *
    10n ** BigInt(strength.scale) *
    doseFactor;
  const denominator =
    strength.digits * 10n ** BigInt(dose.scale + days.scale) * strengthFactor;
  const scaled = numerator * 1000000n;
  if (scaled % denominator !== 0n) return null;
  const whole = scaled / denominator;
  const text = `${whole / 1000000n}.${String(whole % 1000000n).padStart(6, "0")}`;
  return text.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

export function evaluateLineQuantityMismatch(
  line: {
    doseAmount?: string;
    doseUnit?: string;
    dispensingUnit?: string;
    frequency?: (typeof prescriptionFrequencies)[number];
    durationDays?: string;
    totalQuantity?: string;
    drugDisplayName?: string;
  },
  profile?: DrugDoseProfile,
): {
  isMismatch: boolean;
  unverifiable?: boolean;
  expectedQuantity?: string;
  message?: string;
} {
  if (line.frequency === "prn") {
    return { isMismatch: false };
  }
  const expected = calculateExpectedLineQuantity(line, profile);
  if (!expected) {
    return {
      isMismatch: false,
      unverifiable: true,
      message: "缺少可核验的药品规格或单位换算，不能确认发药总量。",
    };
  }
  if (!line.totalQuantity) {
    return { isMismatch: false };
  }
  const actual = decimalAmountSchema.safeParse(line.totalQuantity);
  if (!actual.success || actual.data !== expected) {
    return {
      isMismatch: true,
      expectedQuantity: expected,
      message: `用法频次理论用量为 ${expected}，设定总量为 ${line.totalQuantity}，存在用量冲突`,
    };
  }
  return { isMismatch: false, expectedQuantity: expected };
}

export function evaluatePrescriptionSignGate(input: {
  status: PrescriptionDraftStatus;
  contentHash: string;
  boundSafety?: BoundSafetyEvaluation;
  acknowledgmentCode?: PrescriptionSignAcknowledgmentCode;
  acknowledgmentText?: string;
  lines?: readonly PrescriptionLineInput[];
  practitionerDisplayName?: string;
  requirePractitionerName?: boolean;
}): PrescriptionSignGate {
  if (input.status === "SIGNED") {
    return {
      allowed: false,
      code: "ALREADY_SIGNED",
      message: "该处方已签署。",
    };
  }
  if (input.status === "DECLINED") {
    return {
      allowed: false,
      code: "ALREADY_DECLINED",
      message: "医生已拒绝签署，请先保存新的处方草稿。",
    };
  }

  if (
    input.lines &&
    (input.lines.length === 0 ||
      input.lines.some(
        (line) => !prescriptionLineInputSchema.safeParse(line).success,
      ))
  ) {
    return {
      allowed: false,
      code: "DRAFT_INCOMPLETE",
      message: "处方行缺少目录绑定或完整用法，不能签署。",
    };
  }

  if (input.lines) {
    for (const line of input.lines) {
      const mismatch = evaluateLineQuantityMismatch(line);
      if (mismatch.isMismatch) {
        return {
          allowed: false,
          code: "PRESCRIPTION_QUANTITY_MISMATCH",
          message: `${line.drugDisplayName || "处方药品"}：${mismatch.message}，禁止签署处方。`,
        };
      }
    }
  }

  if (
    input.requirePractitionerName ||
    input.practitionerDisplayName !== undefined
  ) {
    const name = input.practitionerDisplayName?.trim() ?? "";
    if (!name || name.includes("姓名未建立")) {
      return {
        allowed: false,
        code: "PRACTITIONER_NAME_REQUIRED",
        message:
          "当前医师执业身份姓名未建立，无法满足医疗法律审计要求，禁止签署处方。",
      };
    }
  }

  if (
    !input.boundSafety ||
    input.boundSafety.contentHash !== input.contentHash
  ) {
    return {
      allowed: false,
      code: "SAFETY_EVALUATION_MISSING_OR_STALE",
      message: "必须先对当前草稿版本完成安全检查。",
    };
  }

  if (input.boundSafety.overallOutcome === "BLOCKED") {
    return {
      allowed: false,
      code: "SAFETY_BLOCKED_NO_OVERRIDE",
      message: prescriptionUiCopy.blockedCannotSign,
    };
  }

  if (input.boundSafety.snapshot) {
    const allergyFamily = input.boundSafety.snapshot.families.find(
      (f) => f.id === "ALLERGY",
    );
    if (allergyFamily && allergyFamily.status === "CONFLICT") {
      return {
        allowed: false,
        code: "ALLERGY_CONFLICT_BLOCKED",
        message:
          allergyFamily.detail ||
          "过敏事实存在冲突（病历记录与结构化过敏史不一致），禁止签署处方。",
      };
    }
  }

  if (input.boundSafety.overallOutcome === "ABSTAINED") {
    const acknowledged =
      input.acknowledgmentCode === "SAFETY_INCOMPLETE_ACKNOWLEDGED" &&
      Boolean(input.acknowledgmentText?.trim());
    if (!acknowledged) {
      return {
        allowed: false,
        code: "SAFETY_INCOMPLETE_ACK_REQUIRED",
        message: prescriptionUiCopy.abstainAckRequired,
      };
    }
  }

  return {
    allowed: true,
    code: "READY_TO_SIGN",
    message: prescriptionUiCopy.signConfirmPrompt,
  };
}

export function toSafetyLines(lines: readonly PrescriptionLineInput[]) {
  return lines.map((line) => ({
    lineId: line.lineId,
    drugCode: line.drugCode,
    allergenCodes: line.allergenCodes,
    doseAmount: line.doseAmount,
    doseUnit: line.doseUnit,
    route: line.route,
    frequency: line.frequency,
    durationDays: line.durationDays,
  }));
}
