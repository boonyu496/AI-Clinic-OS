import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  DispenseLineConfirmation,
  DispenseVerificationRecord,
} from "./dispensing.js";
import { fefoAllocationIdentitySchema } from "./dispensing.js";
import {
  addDecimalStrings,
  compareDecimalStrings,
  positiveInventoryDecimalStringSchema,
  subtractDecimalStrings,
} from "./inventory-batch-read-model.js";

export const stockPostingOperations = [
  "DEDUCT",
  "RETURN",
  "CANCEL_REMAINDER",
] as const;

export type StockPostingOperation = (typeof stockPostingOperations)[number];

export const stockPostingKinds = ["FULL", "PARTIAL"] as const;

export type StockPostingKind = (typeof stockPostingKinds)[number];

export const stockPostingStatuses = [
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

export type StockPostingStatus = (typeof stockPostingStatuses)[number];

export const stockPostingReasonCodes = [
  "FULL_SUPPLY",
  "PARTIAL_SUPPLY",
  "PATIENT_UNAVAILABLE",
  "STOCK_UNAVAILABLE",
  "CLINICAL_CHANGE",
  "DISPENSE_ERROR",
] as const;

export type StockPostingReasonCode = (typeof stockPostingReasonCodes)[number];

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

export const stockPostingUiCopy = {
  postAction: "确认库存扣减",
  partialAction: "部分发药扣减",
  returnAction: "退药入库",
  cancelAction: "撤销未发剩余",
  postConfirmPrompt:
    "库存扣减会写入 ERP 库存事务，并在成功后记录 MedicationDispense。核验、签署或保存不能代替本操作。超时后系统会查询结果，不会盲目重复扣减。",
  notVerified: "尚未完成发药核验，不能扣减库存。",
  pendingReconciliation:
    "上次库存过账结果未知，必须先对账，不能继续扣减、退药或撤销。",
  alreadyCancelled: "未发剩余已撤销，不能再扣减库存。",
  nothingRemaining: "没有可扣减的剩余数量。",
  nothingPostedToReturn: "没有已扣减数量可供退药。",
  quantityExceedsRemaining: "本次数量超过可发剩余，不能扣减。",
  quantityExceedsPosted: "退药数量超过该次已扣减净额。",
  lineMismatch: "过账药品行与已核验处方行不一致。",
  batchMismatch: "过账批次与已核验批次不一致。",
  snapshotStale: "库存快照已更新，请刷新 FEFO 预览后再过账。",
  allocationMismatch: "过账 FEFO 分配与核验盖章不一致。",
  acknowledgementRequired: "必须显式确认库存过账。核验不能代替扣库。",
  reasonRequired: "部分发药、退药或撤销必须选择原因。",
  relatedPostingRequired: "退药必须关联一次已成功的扣减记录。",
  relatedPostingNotFound: "未找到可退药的扣减记录。",
  negativeStockForbidden: "禁止导致负库存的发药。",
  unsignedCannotPost: "未签署处方不能扣减库存。",
  aiCannotPost: "AI 不能扣减库存或退药。",
  adminCannotPost: "诊所管理员不能扣减库存或退药。",
} as const;

export const stockPostingLineSchema = z.strictObject({
  lineId: z.string().min(1).max(64),
  erpItemCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/),
  selectedBatchId: scopedBatchId,
  selectedExpiryDate: isoDate,
  actualBaseQuantity: positiveInventoryDecimalStringSchema,
  fefoAllocationIdentity: fefoAllocationIdentitySchema,
});

export type StockPostingLine = z.infer<typeof stockPostingLineSchema>;

export const stockPostingInputSchema = z
  .strictObject({
    operation: z.enum(stockPostingOperations),
    postingKind: z.enum(stockPostingKinds).optional(),
    relatedPostingId: z.string().min(1).max(64).optional(),
    lines: z.array(stockPostingLineSchema).min(1).max(20),
    reasonCode: z.enum(stockPostingReasonCodes).optional(),
    acknowledged: z.literal(true),
  })
  .superRefine((value, context) => {
    if (value.operation === "DEDUCT" && !value.postingKind) {
      context.addIssue({
        code: "custom",
        path: ["postingKind"],
        message: "DEDUCT requires postingKind",
      });
    }
    if (value.operation !== "DEDUCT" && value.postingKind) {
      context.addIssue({
        code: "custom",
        path: ["postingKind"],
        message: "postingKind is only valid for DEDUCT",
      });
    }
    if (value.operation === "RETURN" && !value.relatedPostingId) {
      context.addIssue({
        code: "custom",
        path: ["relatedPostingId"],
        message: "RETURN requires relatedPostingId",
      });
    }
  });

export type StockPostingInput = z.infer<typeof stockPostingInputSchema>;

export type StockPostingDenyCode =
  | "NOT_VERIFIED"
  | "PENDING_RECONCILIATION"
  | "ALREADY_CANCELLED"
  | "NOTHING_REMAINING"
  | "NOTHING_POSTED_TO_RETURN"
  | "QUANTITY_EXCEEDS_REMAINING"
  | "QUANTITY_EXCEEDS_POSTED"
  | "LINE_IDENTITY_MISMATCH"
  | "BATCH_MISMATCH"
  | "FEFO_ALLOCATION_MISMATCH"
  | "MISSING_ACKNOWLEDGEMENT"
  | "REASON_REQUIRED"
  | "RELATED_POSTING_REQUIRED"
  | "RELATED_POSTING_NOT_FOUND"
  | "NEGATIVE_STOCK_FORBIDDEN";

export type StockPostingGate =
  | { allowed: true; code: "READY_TO_POST"; message: string }
  | {
      allowed: false;
      code: StockPostingDenyCode;
      message: string;
    };

export interface StockPostingRecord {
  id: string;
  encounterId: string;
  patientId: string;
  verificationId: string;
  operation: StockPostingOperation;
  postingKind?: StockPostingKind;
  relatedPostingId?: string;
  reasonCode?: StockPostingReasonCode;
  actorId: string;
  actorRole: "DOCTOR" | "NURSE";
  lines: StockPostingLine[];
  payloadHash: string;
  status: StockPostingStatus;
  stockMutated: boolean;
  sourceEventId: string;
  mappingVersion: "aci0127-stock-posting-v1";
  erpDocumentId?: string;
  fhirMedicationDispenseId?: string;
  compensationErpDocumentId?: string;
  failureCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockLineLedger {
  lineId: string;
  verifiedQuantity: string;
  postedQuantity: string;
  returnedQuantity: string;
  netQuantity: string;
  remainingQuantity: string;
}

export interface StockLedger {
  aggregateStatus: StockPostingStatus;
  cancelledRemainder: boolean;
  hasPendingReconciliation: boolean;
  stockMutated: boolean;
  lines: readonly StockLineLedger[];
}

const COMPLETED_DEDUCT = new Set<StockPostingStatus>([
  "POSTED",
  "PARTIALLY_DISPENSED",
]);

export function stockPostingPayloadHash(input: StockPostingInput): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

function lineById(
  lines: readonly StockLineLedger[],
  lineId: string,
): StockLineLedger | undefined {
  return lines.find((item) => item.lineId === lineId);
}

export function buildStockLedger(
  verification: DispenseVerificationRecord,
  postings: readonly StockPostingRecord[],
): StockLedger {
  const posted = new Map<string, string>();
  const returned = new Map<string, string>();
  let cancelledRemainder = false;
  let hasPendingReconciliation = false;
  let stockMutated = false;

  for (const posting of postings) {
    if (
      posting.status === "PENDING_RECONCILIATION" ||
      posting.status === "POSTING"
    ) {
      hasPendingReconciliation = true;
    }
    if (posting.stockMutated) stockMutated = true;
    if (
      posting.operation === "CANCEL_REMAINDER" &&
      posting.status === "CANCELLED"
    ) {
      cancelledRemainder = true;
    }
    if (
      posting.operation === "DEDUCT" &&
      COMPLETED_DEDUCT.has(posting.status)
    ) {
      for (const line of posting.lines) {
        posted.set(
          line.lineId,
          addDecimalStrings(
            posted.get(line.lineId) ?? "0",
            line.actualBaseQuantity,
          ),
        );
      }
    }
    if (posting.operation === "RETURN" && posting.status === "RETURNED") {
      for (const line of posting.lines) {
        returned.set(
          line.lineId,
          addDecimalStrings(
            returned.get(line.lineId) ?? "0",
            line.actualBaseQuantity,
          ),
        );
      }
    }
  }

  const lines: StockLineLedger[] = verification.lines.map((line) => {
    const postedQuantity = posted.get(line.lineId) ?? "0";
    const returnedQuantity = returned.get(line.lineId) ?? "0";
    const netQuantity = subtractDecimalStrings(
      postedQuantity,
      returnedQuantity,
    );
    const remainingQuantity = cancelledRemainder
      ? "0"
      : subtractDecimalStrings(line.actualBaseQuantity, netQuantity);
    return {
      lineId: line.lineId,
      verifiedQuantity: line.actualBaseQuantity,
      postedQuantity,
      returnedQuantity,
      netQuantity,
      remainingQuantity,
    };
  });

  const netPositive = lines.some(
    (line) => compareDecimalStrings(line.netQuantity, "0") > 0,
  );
  const remainingZero = lines.every(
    (line) => compareDecimalStrings(line.remainingQuantity, "0") === 0,
  );
  const verifiedAllPosted =
    remainingZero &&
    netPositive &&
    lines.every(
      (line) =>
        compareDecimalStrings(line.netQuantity, line.verifiedQuantity) === 0,
    );

  let aggregateStatus: StockPostingStatus = "NOT_POSTED";
  if (hasPendingReconciliation) aggregateStatus = "PENDING_RECONCILIATION";
  else if (verifiedAllPosted) aggregateStatus = "POSTED";
  else if (netPositive) aggregateStatus = "PARTIALLY_DISPENSED";
  else if (cancelledRemainder) aggregateStatus = "CANCELLED";
  else if (
    lines.some((line) => compareDecimalStrings(line.returnedQuantity, "0") > 0)
  ) {
    aggregateStatus = "RETURNED";
  }

  return {
    aggregateStatus,
    cancelledRemainder,
    hasPendingReconciliation,
    stockMutated,
    lines,
  };
}

function verifiedLine(
  verification: DispenseVerificationRecord,
  lineId: string,
): DispenseLineConfirmation | undefined {
  return verification.lines.find((line) => line.lineId === lineId);
}

function successfulDeduct(
  postings: readonly StockPostingRecord[],
  postingId: string,
): StockPostingRecord | undefined {
  return postings.find(
    (item) =>
      item.id === postingId &&
      item.operation === "DEDUCT" &&
      COMPLETED_DEDUCT.has(item.status),
  );
}

function returnedAgainst(
  postings: readonly StockPostingRecord[],
  relatedPostingId: string,
  lineId: string,
): string {
  return postings
    .filter(
      (item) =>
        item.operation === "RETURN" &&
        item.status === "RETURNED" &&
        item.relatedPostingId === relatedPostingId,
    )
    .reduce((sum, item) => {
      const line = item.lines.find((entry) => entry.lineId === lineId);
      return line ? addDecimalStrings(sum, line.actualBaseQuantity) : sum;
    }, "0");
}

export function evaluateStockPosting(input: {
  verification?: DispenseVerificationRecord;
  postings?: readonly StockPostingRecord[];
  command?: StockPostingInput;
}): StockPostingGate {
  if (!input.verification) {
    return {
      allowed: false,
      code: "NOT_VERIFIED",
      message: stockPostingUiCopy.notVerified,
    };
  }
  const ledger = buildStockLedger(input.verification, input.postings ?? []);
  if (ledger.hasPendingReconciliation) {
    return {
      allowed: false,
      code: "PENDING_RECONCILIATION",
      message: stockPostingUiCopy.pendingReconciliation,
    };
  }
  if (!input.command) {
    return {
      allowed: true,
      code: "READY_TO_POST",
      message: stockPostingUiCopy.postConfirmPrompt,
    };
  }
  if (input.command.acknowledged !== true) {
    return {
      allowed: false,
      code: "MISSING_ACKNOWLEDGEMENT",
      message: stockPostingUiCopy.acknowledgementRequired,
    };
  }
  if (
    (input.command.operation === "RETURN" ||
      input.command.operation === "CANCEL_REMAINDER" ||
      input.command.postingKind === "PARTIAL") &&
    !input.command.reasonCode
  ) {
    return {
      allowed: false,
      code: "REASON_REQUIRED",
      message: stockPostingUiCopy.reasonRequired,
    };
  }

  if (input.command.operation === "CANCEL_REMAINDER") {
    if (ledger.cancelledRemainder) {
      return {
        allowed: false,
        code: "ALREADY_CANCELLED",
        message: stockPostingUiCopy.alreadyCancelled,
      };
    }
    const remaining = ledger.lines.some(
      (line) => compareDecimalStrings(line.remainingQuantity, "0") > 0,
    );
    if (!remaining) {
      return {
        allowed: false,
        code: "NOTHING_REMAINING",
        message: stockPostingUiCopy.nothingRemaining,
      };
    }
    return {
      allowed: true,
      code: "READY_TO_POST",
      message: stockPostingUiCopy.postConfirmPrompt,
    };
  }

  if (input.command.operation === "RETURN") {
    if (!input.command.relatedPostingId) {
      return {
        allowed: false,
        code: "RELATED_POSTING_REQUIRED",
        message: stockPostingUiCopy.relatedPostingRequired,
      };
    }
    const source = successfulDeduct(
      input.postings ?? [],
      input.command.relatedPostingId,
    );
    if (!source) {
      return {
        allowed: false,
        code: "RELATED_POSTING_NOT_FOUND",
        message: stockPostingUiCopy.relatedPostingNotFound,
      };
    }
    for (const line of input.command.lines) {
      const sourceLine = source.lines.find(
        (item) => item.lineId === line.lineId,
      );
      if (!sourceLine) {
        return {
          allowed: false,
          code: "LINE_IDENTITY_MISMATCH",
          message: stockPostingUiCopy.lineMismatch,
        };
      }
      if (
        sourceLine.erpItemCode !== line.erpItemCode ||
        sourceLine.selectedBatchId !== line.selectedBatchId ||
        sourceLine.selectedExpiryDate !== line.selectedExpiryDate
      ) {
        return {
          allowed: false,
          code: "BATCH_MISMATCH",
          message: stockPostingUiCopy.batchMismatch,
        };
      }
      const alreadyReturned = returnedAgainst(
        input.postings ?? [],
        source.id,
        line.lineId,
      );
      const returnable = subtractDecimalStrings(
        sourceLine.actualBaseQuantity,
        alreadyReturned,
      );
      if (compareDecimalStrings(line.actualBaseQuantity, returnable) > 0) {
        return {
          allowed: false,
          code: "QUANTITY_EXCEEDS_POSTED",
          message: stockPostingUiCopy.quantityExceedsPosted,
        };
      }
    }
    return {
      allowed: true,
      code: "READY_TO_POST",
      message: stockPostingUiCopy.postConfirmPrompt,
    };
  }

  if (ledger.cancelledRemainder) {
    return {
      allowed: false,
      code: "ALREADY_CANCELLED",
      message: stockPostingUiCopy.alreadyCancelled,
    };
  }

  for (const line of input.command.lines) {
    const signed = verifiedLine(input.verification, line.lineId);
    if (!signed) {
      return {
        allowed: false,
        code: "LINE_IDENTITY_MISMATCH",
        message: stockPostingUiCopy.lineMismatch,
      };
    }
    if (
      signed.erpItemCode !== line.erpItemCode ||
      signed.selectedBatchId !== line.selectedBatchId ||
      signed.selectedExpiryDate !== line.selectedExpiryDate
    ) {
      return {
        allowed: false,
        code: "BATCH_MISMATCH",
        message: stockPostingUiCopy.batchMismatch,
      };
    }
    if (
      signed.fefoAllocationIdentity.sourceVersion !==
        line.fefoAllocationIdentity.sourceVersion ||
      signed.fefoAllocationIdentity.batchId !==
        line.fefoAllocationIdentity.batchId ||
      signed.fefoAllocationIdentity.warehouseCode !==
        line.fefoAllocationIdentity.warehouseCode ||
      line.fefoAllocationIdentity.batchId !== line.selectedBatchId ||
      line.fefoAllocationIdentity.expiryDate !== line.selectedExpiryDate
    ) {
      return {
        allowed: false,
        code: "FEFO_ALLOCATION_MISMATCH",
        message: stockPostingUiCopy.allocationMismatch,
      };
    }
    const ledgerLine = lineById(ledger.lines, line.lineId);
    if (!ledgerLine) {
      return {
        allowed: false,
        code: "LINE_IDENTITY_MISMATCH",
        message: stockPostingUiCopy.lineMismatch,
      };
    }
    if (compareDecimalStrings(ledgerLine.remainingQuantity, "0") === 0) {
      return {
        allowed: false,
        code: "NOTHING_REMAINING",
        message: stockPostingUiCopy.nothingRemaining,
      };
    }
    if (
      compareDecimalStrings(
        line.actualBaseQuantity,
        ledgerLine.remainingQuantity,
      ) > 0
    ) {
      return {
        allowed: false,
        code: "QUANTITY_EXCEEDS_REMAINING",
        message: stockPostingUiCopy.quantityExceedsRemaining,
      };
    }
    if (
      input.command.postingKind === "FULL" &&
      compareDecimalStrings(
        line.actualBaseQuantity,
        ledgerLine.remainingQuantity,
      ) !== 0
    ) {
      return {
        allowed: false,
        code: "QUANTITY_EXCEEDS_REMAINING",
        message: stockPostingUiCopy.quantityExceedsRemaining,
      };
    }
  }

  if (
    input.command.postingKind === "FULL" &&
    input.command.lines.length !== input.verification.lines.length
  ) {
    return {
      allowed: false,
      code: "LINE_IDENTITY_MISMATCH",
      message: stockPostingUiCopy.lineMismatch,
    };
  }

  return {
    allowed: true,
    code: "READY_TO_POST",
    message: stockPostingUiCopy.postConfirmPrompt,
  };
}

export function resultingPostingStatus(input: {
  operation: StockPostingOperation;
  ledgerAfter: StockLedger;
}): StockPostingStatus {
  if (input.operation === "CANCEL_REMAINDER") return "CANCELLED";
  if (input.operation === "RETURN") return "RETURNED";
  if (input.ledgerAfter.aggregateStatus === "POSTED") return "POSTED";
  return "PARTIALLY_DISPENSED";
}
