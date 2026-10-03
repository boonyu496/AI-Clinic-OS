import type { ResourceScope } from "../domain/authorization.js";
import type { ErpBatchInventorySnapshot } from "../domain/inventory-batch-read-model.js";

export interface ErpNextInventoryReadInput {
  scope: ResourceScope;
  erpItemCode: string;
  correlationId: string;
}

export type ErpNextInventoryReadErrorCode =
  "ERPNEXT_INVENTORY_UNAVAILABLE" | "ERPNEXT_INVENTORY_INVALID_RESPONSE";

export class ErpNextInventoryReadError extends Error {
  constructor(
    readonly code: ErpNextInventoryReadErrorCode,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "ErpNextInventoryReadError";
  }
}

export interface ErpNextInventoryReader {
  readBatchInventory(
    input: ErpNextInventoryReadInput,
  ): Promise<ErpBatchInventorySnapshot>;
}
