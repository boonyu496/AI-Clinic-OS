import type { ResourceScope } from "../domain/authorization.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type {
  CreateDrugManualInput,
  DrugCatalogImportDraftRow,
  IntakeDraft,
  IntakeDraftLine,
  PostIntakeInput,
} from "../domain/drug-intake-shelf.js";

export interface ActorContext {
  id: string;
  role?: string | undefined;
}
export interface DrugCatalogBatchResult {
  createdCount: number;
  items: DrugCatalogItem[];
  existingCount?: number;
  failedRows?: Array<{ rowNumber: number; code: string; message: string }>;
}

export interface ShelfLocationRecord {
  drugId: string;
  shelfLocation: string | null;
  displayLocation: string; // "未登记" if null
  notes?: string | undefined;
  updatedBy?: string | undefined;
  updatedAt?: string | undefined;
}

export interface DrugCatalogWriter {
  createDrug(
    scope: ResourceScope,
    input: CreateDrugManualInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<DrugCatalogItem>;

  batchCreateDrugs(
    scope: ResourceScope,
    rows: DrugCatalogImportDraftRow[],
    actor: ActorContext,
    correlationId: string,
  ): Promise<DrugCatalogBatchResult>;

  getShelfLocation(
    scope: ResourceScope,
    drugId: string,
  ): Promise<ShelfLocationRecord>;

  setShelfLocation(
    scope: ResourceScope,
    drugId: string,
    shelfLocation: string | null,
    notes: string | undefined,
    actor: ActorContext,
    correlationId: string,
  ): Promise<ShelfLocationRecord>;

  getExistingShelfLocationsMap?(
    scope: ResourceScope,
  ): Promise<Map<string, string>>;
}

export interface IntakePostingReceipt {
  draftId: string;
  erpStockEntryId: string;
  status: "POSTED";
  warehouseCode: string;
  lineCount: number;
  postedAt: string;
  correlationId: string;
}

export type PurchaseIntakeReceipt =
  | {
      draftId: string;
      status: "REVIEW_REQUIRED";
      purchaseReceiptId: string;
      totalAmount: string;
      currency: string;
      supplierCode: string;
    }
  | {
      draftId: string;
      status: "POSTED";
      purchaseReceiptId: string;
      totalAmount: string;
      currency: string;
      supplierCode: string;
      stockLedgerEntryIds: string[];
      verificationHash: string;
      postedAt: string;
    };

export interface DrugIntakeDraftStore {
  registerSupplier?(
    scope: ResourceScope,
    name: string,
    actor: ActorContext,
    correlationId: string,
  ): Promise<{ code: string; name: string }>;
  createDraft(
    scope: ResourceScope,
    draftType: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE",
    warehouseCode: string,
    lines: IntakeDraftLine[],
    actor: ActorContext,
    correlationId: string,
    idempotencyKey?: string,
    supplierName?: string,
    sourceFileName?: string,
    sourceFileSha256?: string,
    sourceSheetName?: string,
  ): Promise<IntakeDraft>;

  getDraft(
    scope: ResourceScope,
    draftId: string,
  ): Promise<IntakeDraft | undefined>;

  listDrafts(
    scope: ResourceScope,
    limit?: number,
    offset?: number,
  ): Promise<IntakeDraft[]>;
  updateDraft?(
    scope: ResourceScope,
    draftId: string,
    expectedVersion: number,
    lines: IntakeDraftLine[],
    actor: ActorContext,
    correlationId: string,
  ): Promise<IntakeDraft>;

  postDraft(
    scope: ResourceScope,
    input: PostIntakeInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<IntakePostingReceipt | PurchaseIntakeReceipt>;
}
