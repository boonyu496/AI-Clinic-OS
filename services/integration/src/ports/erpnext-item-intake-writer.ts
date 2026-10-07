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
    specification?: string,
    manufacturer?: string,
  ): Promise<ErpNextItemRecord>;
}

export interface ErpPurchaseReceiptInput extends ErpNextIntakePostInput {
  supplierCode: string;
  approvedTotal?: string | undefined;
  revisionFrom?: ErpPurchaseReceiptInput;
}

export type ErpPurchaseReceiptResult =
  | { outcome: "UNKNOWN" }
  | {
      outcome: "REVIEW_REQUIRED";
      purchaseReceiptId: string;
      totalAmount: string;
      currency: string;
    }
  | {
      outcome: "POSTED";
      purchaseReceiptId: string;
      totalAmount: string;
      currency: string;
      stockLedgerEntryIds: string[];
      verificationHash: string;
      verifiedAt: string;
    };

export interface DrugImportErpOptions {
  warehouseCode: string;
  warehouseName: string;
  company: string;
  currency: string;
  suppliers: Array<{ code: string; name: string }>;
  items: Array<{
    code: string;
    name: string;
    specification: string;
    manufacturer: string;
    stockUnit: string;
  }>;
}

export interface ErpNextPurchaseReceiptWriter {
  ensureSupplier?(
    scope: ResourceScope,
    name: string,
  ): Promise<{ code: string; name: string }>;
  getConfiguredWarehouseCode?(scope: ResourceScope): string;
  getImportOptions(scope: ResourceScope): Promise<DrugImportErpOptions>;
  postPurchaseReceipt(
    input: ErpPurchaseReceiptInput,
  ): Promise<ErpPurchaseReceiptResult>;
}

export interface ErpNextIntakeLine {
  drugName?: string | undefined;
  specification?: string | undefined;
  manufacturer?: string | undefined;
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
