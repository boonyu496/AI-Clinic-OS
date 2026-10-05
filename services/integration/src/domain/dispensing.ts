import { createHash } from "node:crypto";
import { z } from "zod";
import {
  buildFefoBatchReadModel,
  inventoryWarehouseCodeSchema,
  type ErpBatchInventorySnapshot,
  type FefoBatchReadModel,
  positiveInventoryDecimalStringSchema,
} from "./inventory-batch-read-model.js";
import type {
  PrescriptionDraft,
  PrescriptionLineInput,
} from "./prescription.js";

export const dispenseVerificationKinds = [
  "SELF_DISPENSE_VERIFIED",
  "NURSE_DISPENSE_VERIFIED",
] as const;

export type DispenseVerificationKind =
  (typeof dispenseVerificationKinds)[number];

export const dispenseStockPostingStatuses = [
  "NOT_POSTED",
  "POSTING",
  "POSTED",
  "PARTIALLY_DISPENSED",
  "RETURNED",
  "CANCELLED",
  "FAILED",
  "COMPENSATED",
  "PENDING_RECONCILIATION",
] as const;

export type DispenseStockPostingStatus =
  (typeof dispenseStockPostingStatuses)[number];

export const dispenseReadinessStatuses = [
  "NOT_READY",
  "READY_TO_VERIFY",
  "VERIFIED_AWAITING_STOCK_POSTING",
] as const;

export type DispenseReadinessStatus =
  (typeof dispenseReadinessStatuses)[number];

const isoDate = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}, "Invalid calendar date");

const scopedBatchId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);

export const dispenseUiCopy = {
  verifyAction: "确认发药核验",
  previewAction: "预览发药核验",
  verifyConfirmPrompt:
    "发药是独立于签方的第二次核验。请核对患者、药品、规格、剂型、数量、用法、批次、效期和实发数量。此操作不能由签署、保存、安全检查或 AI 完成。",
  doctorSelfDispense: "医生自助发药（二次核验）",
  nurseDispense: "护士发药核验",
  unsignedCannotDispense: "未签署处方不能发药。",
  aiDraftCannotDispense: "AI 处方候选尚未签署，不能发药。",
  declinedCannotDispense: "医生已拒绝签署，不能发药。",
  alreadyVerified: "该处方已完成发药核验。",
  secondVerificationRequired:
    "必须显式确认二次核验。签署、保存或安全检查不能代替发药。",
  patientMismatch: "核验患者与处方患者不一致。",
  lineMismatch: "核验药品与已签署处方行不一致。",
  batchExpired: "所选批次已过期，不能发药。",
  batchQuarantined: "所选批次处于隔离，不能发药。",
  batchRecalled: "所选批次已召回，不能发药。",
  insufficientStock: "合格库存不足，不能发药。",
  unitConversionNotEstablished: "单位换算未建立，不能发药。",
  batchNotRecommended: "所选批次不在当前 FEFO 推荐中，不能发药。",
  quantityMismatch: "实发基础数量与 FEFO 推荐分配不一致。",
  allocationMismatch: "提交的 FEFO 分配与当前推荐不一致，不能发药。",
  snapshotStale: "库存快照已更新，请刷新 FEFO 预览后再核验或过账。",
  multiBatchNotInScope:
    "所开药品数量超过最早到期批次可用量（当前版本仅支持单批次发药）；请核对数量、分单发药或补充该批次。",
  negativeStockForbidden: "禁止导致负库存的发药。",
  adminCannotDispense: "诊所管理员不能发药。",
  aiCannotDispense: "AI 不能发药。",
  stockDeferred:
    "核验已完成。确认库存扣减才会写入 ERP 库存事务；核验本身不改库存余额。",
  barcodeMismatch: "扫码条形码与处方明细药品不一致，禁止发药。",
  barcodeAmbiguous: "扫码条形码匹配到多个候选药品，存在歧义，禁止发药。",
} as const;

export const fefoAllocationIdentitySchema = z.strictObject({
  sourceVersion: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/),
  validUntil: z.string().datetime({ offset: true }),
  asOfDate: isoDate,
  batchId: scopedBatchId,
  batchNumber: z.string().trim().min(1).max(128),
  warehouseCode: inventoryWarehouseCodeSchema,
  expiryDate: isoDate,
  allocatedBaseQuantity: positiveInventoryDecimalStringSchema,
  baseStockUnit: z.string().trim().min(1).max(64),
  conversionTableVersion: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/),
});

export type FefoAllocationIdentity = z.infer<
  typeof fefoAllocationIdentitySchema
>;

export const barcodeVerificationStatusEnum = z.enum([
  "MATCHED",
  "MISMATCH",
  "AMBIGUOUS",
  "NOT_SCANNED",
]);

export type BarcodeVerificationStatus = z.infer<
  typeof barcodeVerificationStatusEnum
>;

export const dispenseLineConfirmationSchema = z.strictObject({
  lineId: z.string().min(1).max(64),
  drugCode: z.string().min(1).max(64),
  drugDisplayName: z.string().min(1).max(256),
  erpItemCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/),
  requestedQuantity: positiveInventoryDecimalStringSchema,
  requestedUnit: z.string().trim().min(1).max(64),
  selectedBatchId: scopedBatchId,
  selectedExpiryDate: isoDate,
  actualBaseQuantity: positiveInventoryDecimalStringSchema,
  fefoAllocationIdentity: fefoAllocationIdentitySchema,
  scannedBarcode: z.string().trim().min(1).max(128),
  barcodeScanProof: z.string().min(1).max(160),
  barcodeVerificationStatus: barcodeVerificationStatusEnum.optional(),
  barcodeVerifiedAt: z.string().datetime({ offset: true }).optional(),
});

export type DispenseLineConfirmation = z.infer<
  typeof dispenseLineConfirmationSchema
>;

export const dispenseVerificationInputSchema = z.strictObject({
  confirmedPatientId: z.string().min(1).max(128),
  lines: z.array(dispenseLineConfirmationSchema).min(1).max(20),
  secondVerificationAcknowledged: z.literal(true),
});

export type DispenseVerificationInput = z.infer<
  typeof dispenseVerificationInputSchema
>;

export type DispenseDenyCode =
  | "NOT_SIGNED"
  | "AI_DRAFT_NOT_SIGNED"
  | "ALREADY_DECLINED"
  | "ALREADY_VERIFIED"
  | "MISSING_SECOND_VERIFICATION"
  | "PATIENT_MISMATCH"
  | "LINE_IDENTITY_MISMATCH"
  | "BARCODE_MISMATCH"
  | "AMBIGUOUS_BARCODE"
  | "BATCH_EXPIRED"
  | "BATCH_QUARANTINED"
  | "BATCH_RECALLED"
  | "INSUFFICIENT_ELIGIBLE_STOCK"
  | "UNIT_CONVERSION_NOT_ESTABLISHED"
  | "BATCH_NOT_IN_FEFO_RECOMMENDATION"
  | "QUANTITY_MISMATCH"
  | "FEFO_ALLOCATION_MISMATCH"
  | "FEFO_SNAPSHOT_STALE"
  | "MULTI_BATCH_ALLOCATION_NOT_IN_SCOPE"
  | "NEGATIVE_STOCK_FORBIDDEN";

export type DispenseVerificationGate =
  | {
      allowed: true;
      code: "READY_TO_VERIFY";
      status: "READY_TO_VERIFY";
      message: string;
    }
  | {
      allowed: false;
      code: DispenseDenyCode;
      status: Exclude<DispenseReadinessStatus, "READY_TO_VERIFY">;
      message: string;
    };

export interface DispenseVerificationRecord {
  id: string;
  encounterId: string;
  patientId: string;
  prescriptionDraftId: string;
  prescriptionVersion: number;
  verificationKind: DispenseVerificationKind;
  actorId: string;
  actorRole: "DOCTOR" | "NURSE";
  lines: DispenseLineConfirmation[];
  payloadHash: string;
  stockPostingStatus: DispenseStockPostingStatus;
  stockMutated: boolean;
  verifiedAt: string;
}

export function dispenseVerificationKindForRole(
  role: "DOCTOR" | "NURSE",
): DispenseVerificationKind {
  return role === "DOCTOR"
    ? "SELF_DISPENSE_VERIFIED"
    : "NURSE_DISPENSE_VERIFIED";
}

export function dispensePayloadHash(input: DispenseVerificationInput): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function dispenseVerificationEvidenceHash(
  record: DispenseVerificationRecord,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        id: record.id,
        encounterId: record.encounterId,
        patientId: record.patientId,
        prescriptionDraftId: record.prescriptionDraftId,
        prescriptionVersion: record.prescriptionVersion,
        verificationKind: record.verificationKind,
        actorId: record.actorId,
        actorRole: record.actorRole,
        lines: record.lines,
        payloadHash: record.payloadHash,
        verifiedAt: record.verifiedAt,
      }),
    )
    .digest("hex");
}

export function evaluateDispenseReadiness(input: {
  draft?: Pick<PrescriptionDraft, "status">;
  existingVerification?: DispenseVerificationRecord;
}): DispenseVerificationGate {
  if (input.existingVerification) {
    return {
      allowed: false,
      code: "ALREADY_VERIFIED",
      status: "VERIFIED_AWAITING_STOCK_POSTING",
      message: dispenseUiCopy.alreadyVerified,
    };
  }
  const status = input.draft?.status;
  if (status === "SIGNED") {
    return {
      allowed: true,
      code: "READY_TO_VERIFY",
      status: "READY_TO_VERIFY",
      message: dispenseUiCopy.verifyConfirmPrompt,
    };
  }
  if (status === "DRAFT_AI_GENERATED") {
    return {
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      status: "NOT_READY",
      message: dispenseUiCopy.aiDraftCannotDispense,
    };
  }
  if (status === "DECLINED") {
    return {
      allowed: false,
      code: "ALREADY_DECLINED",
      status: "NOT_READY",
      message: dispenseUiCopy.declinedCannotDispense,
    };
  }
  return {
    allowed: false,
    code: "NOT_SIGNED",
    status: "NOT_READY",
    message: dispenseUiCopy.unsignedCannotDispense,
  };
}

function signedLineById(
  lines: readonly PrescriptionLineInput[],
  lineId: string,
): PrescriptionLineInput | undefined {
  return lines.find((line) => line.lineId === lineId);
}

function exclusionDeny(
  reason: string,
): Extract<DispenseVerificationGate, { allowed: false }> | undefined {
  if (reason === "EXPIRED") {
    return {
      allowed: false,
      code: "BATCH_EXPIRED",
      status: "NOT_READY",
      message: dispenseUiCopy.batchExpired,
    };
  }
  if (reason === "QUARANTINED") {
    return {
      allowed: false,
      code: "BATCH_QUARANTINED",
      status: "NOT_READY",
      message: dispenseUiCopy.batchQuarantined,
    };
  }
  if (reason === "RECALLED") {
    return {
      allowed: false,
      code: "BATCH_RECALLED",
      status: "NOT_READY",
      message: dispenseUiCopy.batchRecalled,
    };
  }
  if (reason === "NO_AVAILABLE_QUANTITY") {
    return {
      allowed: false,
      code: "INSUFFICIENT_ELIGIBLE_STOCK",
      status: "NOT_READY",
      message: dispenseUiCopy.insufficientStock,
    };
  }
  return undefined;
}

export function evaluateDispenseLineAgainstFefo(input: {
  signedLine: PrescriptionLineInput;
  confirmation: DispenseLineConfirmation;
  fefo: FefoBatchReadModel;
}): Extract<DispenseVerificationGate, { allowed: false }> | undefined {
  if (
    input.confirmation.lineId !== input.signedLine.lineId ||
    input.confirmation.drugCode !== input.signedLine.drugCode ||
    input.confirmation.drugDisplayName !== input.signedLine.drugDisplayName
  ) {
    return {
      allowed: false,
      code: "LINE_IDENTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.lineMismatch,
    };
  }
  const expectedUnit =
    input.signedLine.dispensingUnitLabel ?? input.signedLine.dispensingUnit;
  if (
    input.confirmation.requestedQuantity !== input.signedLine.totalQuantity ||
    input.confirmation.requestedUnit !== expectedUnit
  ) {
    return {
      allowed: false,
      code: "QUANTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.quantityMismatch,
    };
  }
  if (input.confirmation.barcodeVerificationStatus === "MISMATCH") {
    return {
      allowed: false,
      code: "BARCODE_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.barcodeMismatch,
    };
  }
  if (input.confirmation.barcodeVerificationStatus === "AMBIGUOUS") {
    return {
      allowed: false,
      code: "AMBIGUOUS_BARCODE",
      status: "NOT_READY",
      message: dispenseUiCopy.barcodeAmbiguous,
    };
  }
  if (
    !barcodeMatchesLine(
      input.confirmation.scannedBarcode,
      input.signedLine,
      input.confirmation.erpItemCode,
    )
  ) {
    return {
      allowed: false,
      code: "BARCODE_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.barcodeMismatch,
    };
  }
  if (input.fefo.conversion.outcome !== "CONVERTED") {
    return {
      allowed: false,
      code: "UNIT_CONVERSION_NOT_ESTABLISHED",
      status: "NOT_READY",
      message: dispenseUiCopy.unitConversionNotEstablished,
    };
  }
  const excluded = input.fefo.excludedBatches.find(
    (item) => item.batchId === input.confirmation.selectedBatchId,
  );
  if (excluded) {
    return (
      exclusionDeny(excluded.reason) ?? {
        allowed: false,
        code: "BATCH_NOT_IN_FEFO_RECOMMENDATION",
        status: "NOT_READY",
        message: dispenseUiCopy.batchNotRecommended,
      }
    );
  }
  if (input.fefo.allocationStatus === "INSUFFICIENT_ELIGIBLE_STOCK") {
    return {
      allowed: false,
      code: "INSUFFICIENT_ELIGIBLE_STOCK",
      status: "NOT_READY",
      message: dispenseUiCopy.insufficientStock,
    };
  }
  if (input.fefo.allocations.length !== 1) {
    return {
      allowed: false,
      code: "MULTI_BATCH_ALLOCATION_NOT_IN_SCOPE",
      status: "NOT_READY",
      message: dispenseUiCopy.multiBatchNotInScope,
    };
  }
  const allocation = input.fefo.allocations[0];
  if (!allocation) {
    return {
      allowed: false,
      code: "INSUFFICIENT_ELIGIBLE_STOCK",
      status: "NOT_READY",
      message: dispenseUiCopy.insufficientStock,
    };
  }
  if (allocation.batchId !== input.confirmation.selectedBatchId) {
    return {
      allowed: false,
      code: "BATCH_NOT_IN_FEFO_RECOMMENDATION",
      status: "NOT_READY",
      message: dispenseUiCopy.batchNotRecommended,
    };
  }
  if (allocation.expiryDate !== input.confirmation.selectedExpiryDate) {
    return {
      allowed: false,
      code: "BATCH_NOT_IN_FEFO_RECOMMENDATION",
      status: "NOT_READY",
      message: dispenseUiCopy.batchNotRecommended,
    };
  }
  if (
    allocation.allocatedBaseQuantity !== input.confirmation.actualBaseQuantity
  ) {
    return {
      allowed: false,
      code: "QUANTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.quantityMismatch,
    };
  }
  if (
    input.fefo.conversion.baseQuantity !== input.confirmation.actualBaseQuantity
  ) {
    return {
      allowed: false,
      code: "QUANTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.quantityMismatch,
    };
  }
  return evaluateFefoAllocationMatch({
    confirmation: input.confirmation,
    fefo: input.fefo,
  });
}

export function barcodeMatchesLine(
  barcode: string,
  line: Pick<PrescriptionLineInput, "drugCode" | "catalogItemId">,
  erpItemCode: string,
): boolean {
  return (
    barcode === line.drugCode ||
    barcode === line.catalogItemId ||
    barcode === erpItemCode
  );
}

export function fefoAllocationIdentityFromPreview(
  fefo: FefoBatchReadModel,
): FefoAllocationIdentity | undefined {
  const allocation = fefo.allocations[0];
  if (
    fefo.allocationStatus !== "PREVIEW_COMPLETE" ||
    fefo.allocations.length !== 1 ||
    !allocation ||
    fefo.conversion.outcome !== "CONVERTED"
  ) {
    return undefined;
  }
  return {
    sourceVersion: fefo.sourceVersion,
    validUntil: fefo.validUntil,
    asOfDate: fefo.asOfDate,
    batchId: allocation.batchId,
    batchNumber: allocation.batchNumber,
    warehouseCode: allocation.warehouseCode,
    expiryDate: allocation.expiryDate,
    allocatedBaseQuantity: allocation.allocatedBaseQuantity,
    baseStockUnit: allocation.baseStockUnit,
    conversionTableVersion: fefo.conversion.tableVersion,
  };
}

function allocationIdentityEquals(
  left: FefoAllocationIdentity,
  right: FefoAllocationIdentity,
): boolean {
  // validUntil is Reader TTL metadata generated per live read, not ERP batch identity.
  return (
    left.sourceVersion === right.sourceVersion &&
    left.asOfDate === right.asOfDate &&
    left.batchId === right.batchId &&
    left.batchNumber === right.batchNumber &&
    left.warehouseCode === right.warehouseCode &&
    left.expiryDate === right.expiryDate &&
    left.allocatedBaseQuantity === right.allocatedBaseQuantity &&
    left.baseStockUnit === right.baseStockUnit &&
    left.conversionTableVersion === right.conversionTableVersion
  );
}

export function evaluateFefoAllocationMatch(input: {
  confirmation: Pick<
    DispenseLineConfirmation,
    | "selectedBatchId"
    | "selectedExpiryDate"
    | "actualBaseQuantity"
    | "fefoAllocationIdentity"
  >;
  fefo: FefoBatchReadModel;
}): Extract<DispenseVerificationGate, { allowed: false }> | undefined {
  const expected = fefoAllocationIdentityFromPreview(input.fefo);
  if (!expected) {
    return {
      allowed: false,
      code: "FEFO_ALLOCATION_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.allocationMismatch,
    };
  }
  const submitted = input.confirmation.fefoAllocationIdentity;
  if (submitted.sourceVersion !== expected.sourceVersion) {
    return {
      allowed: false,
      code: "FEFO_SNAPSHOT_STALE",
      status: "NOT_READY",
      message: dispenseUiCopy.snapshotStale,
    };
  }
  if (
    submitted.batchId !== input.confirmation.selectedBatchId ||
    submitted.expiryDate !== input.confirmation.selectedExpiryDate ||
    submitted.allocatedBaseQuantity !== input.confirmation.actualBaseQuantity
  ) {
    return {
      allowed: false,
      code: "FEFO_ALLOCATION_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.allocationMismatch,
    };
  }
  if (!allocationIdentityEquals(submitted, expected)) {
    return {
      allowed: false,
      code: "FEFO_ALLOCATION_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.allocationMismatch,
    };
  }
  return undefined;
}

export function requestedDispensePreviewFromSignedLine(
  line: PrescriptionLineInput,
): { requestedQuantity: string; requestedUnit: string } {
  return {
    requestedQuantity: line.totalQuantity,
    requestedUnit: line.dispensingUnitLabel ?? line.dispensingUnit,
  };
}

export function evaluateLiveFefoForStockPosting(input: {
  verifiedLine: DispenseLineConfirmation;
  postingQuantity: string;
  fefo: FefoBatchReadModel;
}): Extract<DispenseVerificationGate, { allowed: false }> | undefined {
  if (input.fefo.conversion.outcome !== "CONVERTED") {
    return {
      allowed: false,
      code: "UNIT_CONVERSION_NOT_ESTABLISHED",
      status: "NOT_READY",
      message: dispenseUiCopy.unitConversionNotEstablished,
    };
  }
  if (input.fefo.allocationStatus === "INSUFFICIENT_ELIGIBLE_STOCK") {
    return {
      allowed: false,
      code: "INSUFFICIENT_ELIGIBLE_STOCK",
      status: "NOT_READY",
      message: dispenseUiCopy.insufficientStock,
    };
  }
  if (input.fefo.allocations.length !== 1) {
    return {
      allowed: false,
      code: "MULTI_BATCH_ALLOCATION_NOT_IN_SCOPE",
      status: "NOT_READY",
      message: dispenseUiCopy.multiBatchNotInScope,
    };
  }
  const live = fefoAllocationIdentityFromPreview(input.fefo);
  const verified = input.verifiedLine.fefoAllocationIdentity;
  if (!live) {
    return {
      allowed: false,
      code: "FEFO_ALLOCATION_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.allocationMismatch,
    };
  }
  if (verified.sourceVersion !== live.sourceVersion) {
    return {
      allowed: false,
      code: "FEFO_SNAPSHOT_STALE",
      status: "NOT_READY",
      message: dispenseUiCopy.snapshotStale,
    };
  }
  if (
    live.batchId !== input.verifiedLine.selectedBatchId ||
    live.expiryDate !== input.verifiedLine.selectedExpiryDate ||
    live.batchId !== verified.batchId ||
    live.expiryDate !== verified.expiryDate ||
    live.warehouseCode !== verified.warehouseCode
  ) {
    return {
      allowed: false,
      code: "FEFO_SNAPSHOT_STALE",
      status: "NOT_READY",
      message: dispenseUiCopy.snapshotStale,
    };
  }
  if (live.allocatedBaseQuantity !== input.postingQuantity) {
    return {
      allowed: false,
      code: "QUANTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.quantityMismatch,
    };
  }
  return undefined;
}

export function evaluateDispenseVerification(input: {
  draft: PrescriptionDraft;
  confirmation?: DispenseVerificationInput;
  fefoByLineId?: ReadonlyMap<string, FefoBatchReadModel>;
  existingVerification?: DispenseVerificationRecord;
}): DispenseVerificationGate {
  const readiness = evaluateDispenseReadiness({
    draft: input.draft,
    ...(input.existingVerification
      ? { existingVerification: input.existingVerification }
      : {}),
  });
  if (!readiness.allowed) return readiness;
  if (!input.confirmation) return readiness;
  if (input.confirmation.secondVerificationAcknowledged !== true) {
    return {
      allowed: false,
      code: "MISSING_SECOND_VERIFICATION",
      status: "NOT_READY",
      message: dispenseUiCopy.secondVerificationRequired,
    };
  }
  if (input.confirmation.confirmedPatientId !== input.draft.patientId) {
    return {
      allowed: false,
      code: "PATIENT_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.patientMismatch,
    };
  }
  if (input.confirmation.lines.length !== input.draft.lines.length) {
    return {
      allowed: false,
      code: "LINE_IDENTITY_MISMATCH",
      status: "NOT_READY",
      message: dispenseUiCopy.lineMismatch,
    };
  }
  for (const confirmation of input.confirmation.lines) {
    const signedLine = signedLineById(input.draft.lines, confirmation.lineId);
    if (!signedLine) {
      return {
        allowed: false,
        code: "LINE_IDENTITY_MISMATCH",
        status: "NOT_READY",
        message: dispenseUiCopy.lineMismatch,
      };
    }
    const barcodeCandidates = input.draft.lines.filter((line) => {
      const submitted = input.confirmation?.lines.find(
        (item) => item.lineId === line.lineId,
      );
      return barcodeMatchesLine(
        confirmation.scannedBarcode,
        line,
        submitted?.erpItemCode ?? "",
      );
    });
    if (barcodeCandidates.length > 1) {
      return {
        allowed: false,
        code: "AMBIGUOUS_BARCODE",
        status: "NOT_READY",
        message: dispenseUiCopy.barcodeAmbiguous,
      };
    }
    const fefo = input.fefoByLineId?.get(confirmation.lineId);
    if (!fefo) {
      return {
        allowed: false,
        code: "UNIT_CONVERSION_NOT_ESTABLISHED",
        status: "NOT_READY",
        message: dispenseUiCopy.unitConversionNotEstablished,
      };
    }
    const lineGate = evaluateDispenseLineAgainstFefo({
      signedLine,
      confirmation,
      fefo,
    });
    if (lineGate) return lineGate;
  }
  return readiness;
}

export function buildDispenseFefoPreview(input: {
  snapshot: ErpBatchInventorySnapshot;
  requestedQuantity: string;
  requestedUnit: string;
  evaluatedAt: string;
  asOfDate: string;
}): FefoBatchReadModel {
  return buildFefoBatchReadModel({
    snapshot: input.snapshot,
    role: "DISPENSE",
    requestedQuantity: input.requestedQuantity,
    requestedUnit: input.requestedUnit,
    evaluatedAt: input.evaluatedAt,
    asOfDate: input.asOfDate,
  });
}
