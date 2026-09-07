import type { ResourceScope } from "../domain/authorization.js";
import type { StockPostingOperation } from "../domain/stock-posting.js";

export type ErpStockMovementOutcome = "POSTED" | "REJECTED" | "UNKNOWN";

export type ErpStockMovementRejectionCode =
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
