import { createHash } from "node:crypto";
import { z } from "zod";
import type { ClinicRole } from "./authorization-actions.js";

export const clinicOperatingModes = [
  "ACTIVE",
  "STOP_WRITE",
  "READ_ONLY",
] as const;

export type ClinicOperatingMode = (typeof clinicOperatingModes)[number];

export const paperDocTypes = [
  "PAPER-VISIT",
  "PAPER-RX",
  "PAPER-CHARGE",
  "PAPER-DISPENSE",
  "PAPER-RECONCILE",
] as const;

export type PaperDocType = (typeof paperDocTypes)[number];

export const reconciliationEntryStatuses = [
  "MATCHED",
  "DISCREPANCY_FLAGGED",
  "RESOLVED",
] as const;

export type ReconciliationEntryStatus =
  (typeof reconciliationEntryStatuses)[number];

export const discrepancyDispositionActions = [
  "FORMAL_CORRECTION_FILED",
  "PAPER_VOIDED",
  "OVERWRITE_DENIED",
] as const;

export type DiscrepancyDispositionAction =
  (typeof discrepancyDispositionActions)[number];

export interface StopWriteActor {
  id: string;
  role: ClinicRole;
  name: string;
}

export interface StopWriteLatchState {
  tenantId: string;
  clinicId: string;
  cycleId?: string | undefined;
  mode: ClinicOperatingMode;
  latchedAt?: string | undefined;
  latchedBy?: StopWriteActor | undefined;
  reason?: string | undefined;
  transitionedToReadOnlyAt?: string | undefined;
  transitionedToReadOnlyBy?: StopWriteActor | undefined;
  releasedAt?: string | undefined;
  releasedBy?: StopWriteActor | undefined;
  releaseNote?: string | undefined;
  updatedAt: string;
}

export const paperRxLineSchema = z.object({
  drugCode: z.string().trim().min(1, "药品编码不可为空").max(64),
  quantity: z.number().int().positive("药品数量必须为正整数"),
  dosageInstruction: z.string().trim().max(256).optional(),
  batchNumber: z.string().trim().max(64).optional(),
});

export const paperChargeItemSchema = z.object({
  itemId: z.string().trim().min(1, "收费项目编码不可为空").max(64),
  quantity: z.number().int().positive("项目数量必须为正整数"),
  amountCents: z.number().int().nonnegative("单项金额必须为非负整数(分)"),
});

export const paperDispenseLineSchema = z.object({
  drugCode: z.string().trim().min(1, "发药药品编码不可为空").max(64),
  batchNumber: z.string().trim().min(1, "发药批号不可为空").max(64),
  quantity: z.number().int().positive("发药基准数量必须为正整数"),
});

export const paperBusinessDetailsSchema = z
  .object({
    // PAPER-VISIT
    chiefComplaint: z.string().trim().max(500).optional(),
    vitalSignsSummary: z.string().trim().max(500).optional(),
    physicianSignature: z.string().trim().max(128).optional(),

    // PAPER-RX
    lines: z.array(paperRxLineSchema).optional(),

    // PAPER-CHARGE
    items: z.array(paperChargeItemSchema).optional(),
    totalAmountCents: z.number().int().nonnegative().optional(),
    settledAmountCents: z.number().int().nonnegative().optional(),

    // PAPER-DISPENSE
    dispensedAt: z.string().trim().max(64).optional(),
    secondaryChecker: z.string().trim().max(128).optional(),

    // PAPER-RECONCILE
    targetDate: z.string().trim().max(32).optional(),
    expectedTotalCents: z.number().int().nonnegative().optional(),
    actualSettledCents: z.number().int().nonnegative().optional(),
    reconciledBy: z.string().trim().max(128).optional(),

    // 兼容历史字段
    totalAmountMinor: z.number().int().nonnegative().optional(),
    closingAmountMinor: z.number().int().nonnegative().optional(),
    medicationIds: z.array(z.string().trim().min(1).max(64)).optional(),
    batchNo: z.string().trim().max(64).optional(),
    quantity: z.number().int().positive().optional(),
  })
  .optional();

export type PaperRxLine = z.infer<typeof paperRxLineSchema>;
export type PaperChargeItem = z.infer<typeof paperChargeItemSchema>;
export type PaperDispenseLine = z.infer<typeof paperDispenseLineSchema>;
export type PaperBusinessDetails = z.infer<typeof paperBusinessDetailsSchema>;

export type PaperVisitDetails = PaperBusinessDetails;
export type PaperRxDetails = PaperBusinessDetails;
export type PaperChargeDetails = PaperBusinessDetails;
export type PaperDispenseDetails = PaperBusinessDetails;
export type PaperReconcileDetails = PaperBusinessDetails;

export interface PaperReconciliationRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  cycleId?: string | undefined;
  paperDocType: PaperDocType;
  paperSerialNo: string;
  electronicReferenceId: string;
  patientIdentifier: string;
  businessDetails?: PaperBusinessDetails | undefined;
  status: ReconciliationEntryStatus;
  discrepancyNote?: string | undefined;
  dispositionAction?: DiscrepancyDispositionAction | undefined;
  resolutionNote?: string | undefined;
  officialReceiptId?: string | undefined;
  correctionReferenceId?: string | undefined;
  adjudicationReason?: string | undefined;
  resolvedBy?: StopWriteActor | undefined;
  resolvedAt?: string | undefined;
  reconciledBy: StopWriteActor;
  reconciledAt: string;
  createdAt: string;
}

export interface PaperReconciliationDoctorSignOff {
  signedDoctorId: string;
  signedDoctorName: string;
  signedAt: string;
  signOffNote: string;
  summaryHash: string;
}

export interface PaperReconciliationSummary {
  tenantId: string;
  clinicId: string;
  mode: ClinicOperatingMode;
  totalRecords: number;
  byDocType: Record<PaperDocType, number>;
  matchedCount: number;
  discrepancyCount: number;
  resolvedCount: number;
  signOff: PaperReconciliationDoctorSignOff | null;
  canReleaseLatch: boolean;
}

export class StopWriteRuleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "StopWriteRuleError";
  }
}

export const latchStopWriteSchema = z.object({
  reason: z.string().trim().min(3, "停写原因不可少于3个字符").max(500),
});

export const transitionReadOnlySchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const recordPaperReconciliationSchema = z.object({
  paperDocType: z.enum(paperDocTypes),
  paperSerialNo: z.string().trim().min(1, "纸质单据编号不可为空").max(64),
  electronicReferenceId: z
    .string()
    .trim()
    .min(1, "对应电子记录ID不可为空")
    .max(128),
  patientIdentifier: z.string().trim().min(1, "脱敏患者编号不可为空").max(64),
  businessDetails: paperBusinessDetailsSchema,
  status: z.enum(["MATCHED", "DISCREPANCY_FLAGGED"]).optional(),
  discrepancyNote: z.string().trim().max(500).optional(),
});

export const resolveDiscrepancySchema = z
  .object({
    dispositionAction: z.enum(discrepancyDispositionActions),
    resolutionNote: z
      .string()
      .trim()
      .min(3, "处置附言不可少于3个字符")
      .max(500),
    officialReceiptId: z.string().trim().max(128).optional(),
    correctionReferenceId: z.string().trim().min(1).max(128).optional(),
    adjudicationReason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.dispositionAction === "FORMAL_CORRECTION_FILED") {
      if (
        !data.correctionReferenceId ||
        data.correctionReferenceId.trim().length === 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "正式更正处置必须提供有效更正单据引用 correctionReferenceId",
          path: ["correctionReferenceId"],
        });
      }
    } else if (
      data.dispositionAction === "OVERWRITE_DENIED" ||
      data.dispositionAction === "PAPER_VOIDED"
    ) {
      if (
        !data.adjudicationReason ||
        data.adjudicationReason.trim().length < 10
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "裁决或作废必须提供不少于10个字符的专业裁决理由 adjudicationReason",
          path: ["adjudicationReason"],
        });
      }
    }
  });

export interface DiscrepancyResolutionInput {
  recordId: string;
  dispositionAction: DiscrepancyDispositionAction;
  resolutionNote: string;
  officialReceiptId: string;
  correctionReferenceId?: string | undefined;
  adjudicationReason?: string | undefined;
  resolvedBy: StopWriteActor;
}

export const signOffReconciliationSchema = z.object({
  signOffNote: z.string().trim().min(3, "医生签字附言不可少于3个字符").max(500),
});

export const releaseStopWriteSchema = z.object({
  releaseNote: z.string().trim().min(3, "解除锁定说明不可少于3个字符").max(500),
});

/**
 * 校验停写状态机转换规则：
 * ACTIVE -> STOP_WRITE
 * STOP_WRITE -> READ_ONLY
 * READ_ONLY -> ACTIVE (要求医生已签署对账总单，且无未解决的 DISCREPANCY_FLAGGED 异常)
 */
export function assertCanLatch(currentState: StopWriteLatchState): void {
  if (currentState.mode === "STOP_WRITE") {
    throw new StopWriteRuleError(
      "ALREADY_LATCHED",
      "当前诊所已处于停写锁定状态（STOP_WRITE），无需重复锁定。",
      409,
    );
  }
  if (currentState.mode === "READ_ONLY") {
    throw new StopWriteRuleError(
      "RECONCILIATION_IN_PROGRESS",
      "当前只读对账周期尚未完成，不能重新停写并清除该周期的未决记录。",
      409,
    );
  }
}

export function assertCanTransitionToReadOnly(
  currentState: StopWriteLatchState,
): void {
  if (currentState.mode !== "STOP_WRITE") {
    throw new StopWriteRuleError(
      "INVALID_STATE_TRANSITION",
      `仅能在 STOP_WRITE 状态下切换至 READ_ONLY 恢复对账模式（当前状态: ${currentState.mode}）。`,
      409,
    );
  }
}

export function computeSummaryHash(
  scope: { tenantId: string; clinicId: string },
  records: readonly PaperReconciliationRecord[],
  doctor: { id: string; name: string },
  signedAt: string,
  signOffNote: string,
): string {
  const summaryCanonical = JSON.stringify({
    tenantId: scope.tenantId,
    clinicId: scope.clinicId,
    totalRecords: records.length,
    records: records
      .map((r) => ({
        id: r.id,
        paperDocType: r.paperDocType,
        paperSerialNo: r.paperSerialNo,
        electronicReferenceId: r.electronicReferenceId,
        status: r.status,
        officialReceiptId: r.officialReceiptId ?? null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    signedDoctorId: doctor.id,
    signedDoctorName: doctor.name,
    signedAt,
    signOffNote,
  });
  return createHash("sha256").update(summaryCanonical, "utf8").digest("hex");
}

export function assertCanSignOff(
  currentState: StopWriteLatchState,
  records: readonly PaperReconciliationRecord[],
): void {
  if (currentState.mode !== "READ_ONLY") {
    throw new StopWriteRuleError(
      "INVALID_STATE_FOR_SIGNOFF",
      `仅能在 READ_ONLY 恢复只读模式下执行医生对账会签（当前状态: ${currentState.mode}）。`,
      409,
    );
  }
  if (records.length === 0) {
    throw new StopWriteRuleError(
      "RECONCILIATION_NO_RECORDS",
      "当前没有录入任何纸质单据，不能执行对账会签；若无纸质单据，须明确核实或录入事故期间登记事实。",
      422,
    );
  }
  const unresolvedDiscrepancies = records.filter(
    (r) => r.status === "DISCREPANCY_FLAGGED",
  );
  if (unresolvedDiscrepancies.length > 0) {
    throw new StopWriteRuleError(
      "UNRESOLVED_DISCREPANCIES",
      `存在 ${unresolvedDiscrepancies.length} 条未解决的账目/病历差异（DISCREPANCY_FLAGGED），禁止会签通过。须核对并修正为 RESOLVED 或 MATCHED。`,
      422,
    );
  }
  if (records.some((r) => !r.officialReceiptId)) {
    throw new StopWriteRuleError(
      "OFFICIAL_RECEIPT_REQUIRED",
      "存在未取得权威核对或正式更正回执的纸质单据，禁止会签。",
      422,
    );
  }
}

export function assertCanRelease(
  currentState: StopWriteLatchState,
  signOff: PaperReconciliationDoctorSignOff | null,
  records?: readonly PaperReconciliationRecord[],
): void {
  if (currentState.mode === "ACTIVE") {
    throw new StopWriteRuleError(
      "ALREADY_ACTIVE",
      "当前诊所已处于 ACTIVE 正常运作模式，无需解除。",
      409,
    );
  }
  if (currentState.mode === "STOP_WRITE") {
    throw new StopWriteRuleError(
      "TRANSITION_TO_READ_ONLY_REQUIRED",
      "系统处于 STOP_WRITE 熔断状态；必须先进入 READ_ONLY 只读对账模式并由主诊医生完成纸质单据对账会签后，方可恢复 ACTIVE。",
      422,
    );
  }
  if (!signOff) {
    throw new StopWriteRuleError(
      "DOCTOR_SIGNOFF_REQUIRED",
      "纸质单据对账尚未经主诊医生签署会签确认，禁止解除锁定恢复常规写入（RB-NO-SILENT-OVERWRITE）。",
      422,
    );
  }
  if (records !== undefined) {
    if (records.length === 0) {
      throw new StopWriteRuleError(
        "RECONCILIATION_NO_RECORDS",
        "当前对账记录为空，不能解除锁定。",
        422,
      );
    }
    const unresolvedDiscrepancies = records.filter(
      (r) => r.status === "DISCREPANCY_FLAGGED",
    );
    if (unresolvedDiscrepancies.length > 0) {
      throw new StopWriteRuleError(
        "UNRESOLVED_DISCREPANCIES",
        `存在 ${unresolvedDiscrepancies.length} 条未解决的账目/病历差异（DISCREPANCY_FLAGGED），禁止解除锁定。`,
        422,
      );
    }
    if (records.some((r) => !r.officialReceiptId)) {
      throw new StopWriteRuleError(
        "OFFICIAL_RECEIPT_REQUIRED",
        "存在未取得权威核对或正式更正回执的纸质单据，禁止解除停写。",
        422,
      );
    }
    const expectedHash = computeSummaryHash(
      { tenantId: currentState.tenantId, clinicId: currentState.clinicId },
      records,
      { id: signOff.signedDoctorId, name: signOff.signedDoctorName },
      signOff.signedAt,
      signOff.signOffNote,
    );
    if (signOff.summaryHash !== expectedHash) {
      throw new StopWriteRuleError(
        "SIGNOFF_SUPERSEDED",
        "会签后纸质对账单据发生了新增或变更，原医生会签已失效，必须重新完成医生对账会签后方可解除停写。",
        422,
      );
    }
  }
}
