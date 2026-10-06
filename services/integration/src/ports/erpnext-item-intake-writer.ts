import type { ResourceScope } from "../domain/authorization.js";

export interface ErpNextItemRecord {
  itemCode: string;
  itemName: string;
  stockUom: string;
}

export interface ErpNextItemWriter {
  ensureItem(
    scope: ResourceScope,
    itemCode: string,
    itemName: string,
    stockUom: string,
    correlationId: string,
  ): Promise<ErpNextItemRecord>;
}

export interface ErpNextIntakeLine {
  erpItemCode: string;
  batchId: string;
  expiryDate: string;
  quantity: string;
  uom: string;
  unitPrice?: string;
}

export interface ErpNextIntakePostInput {
  scope: ResourceScope;
  warehouseCode: string;
  lines: ErpNextIntakeLine[];
  idempotencyKey: string;
  correlationId: string;
  sourceEventId: string;
}

export interface ErpNextIntakePostOutput {
  stockEntryId: string;
  docstatus: 1;
  purpose: "Material Receipt";
  postedAt: string;
}

export interface ErpNextIntakeWriter {
  postMaterialReceipt(
    input: ErpNextIntakePostInput,
  ): Promise<ErpNextIntakePostOutput>;
}
