import type { ResourceScope } from "../domain/authorization.js";
import type { StockPostingOperation } from "../domain/stock-posting.js";

export type ErpStockMovementOutcome = "POSTED" | "REJECTED" | "UNKNOWN";

export type ErpStockMovementRejectionCode =
  | "IDEMPOTENCY_CONFLICT"
  | "NEGATIVE_STOCK_FORBIDDEN"
  | "BATCH_EXPIRED"
  | "BATCH_QUARANTINED"
  | "BATCH_RECALLED"
  | "INSUFFICIENT_ELIGIBLE_STOCK";

export interface ErpStockMovementLine {
  erpItemCode: string;
  batchId: string;
  warehouseCode: string;
  expiryDate: string;
  baseQuantity: string;
  baseStockUnit: string;
}

export interface ErpStockMovementInput {
  scope: ResourceScope;
  correlationId: string;
  sourceEventId: string;
  idempotencyKey: string;
  operation: Extract<StockPostingOperation, "DEDUCT" | "RETURN">;
  lines: readonly ErpStockMovementLine[];
}

export interface ErpStockMovementReceipt {
  outcome: ErpStockMovementOutcome;
  erpDocumentId?: string;
  rejectionCode?: ErpStockMovementRejectionCode;
}

export interface ErpStockMovementQueryInput {
  scope: ResourceScope;
  correlationId: string;
  sourceEventId: string;
  idempotencyKey: string;
}

export interface ErpNextInventoryWriter {
  postMovement(input: ErpStockMovementInput): Promise<ErpStockMovementReceipt>;
  queryMovement(
    input: ErpStockMovementQueryInput,
  ): Promise<ErpStockMovementReceipt | undefined>;
}

export type ErpNextInventoryWriteErrorCode =
  | "ERPNEXT_INVENTORY_WRITE_INVALID_INPUT"
  | "ERPNEXT_INVENTORY_WRITE_UNAVAILABLE"
  | "ERPNEXT_INVENTORY_WRITE_INVALID_RESPONSE"
  | "ERPNEXT_INVENTORY_WRITE_UNAUTHORIZED";

export class ErpNextInventoryWriteError extends Error {
  constructor(
    readonly code: ErpNextInventoryWriteErrorCode,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "ErpNextInventoryWriteError";
  }
}
