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
  ): Promise<{ createdCount: number; items: DrugCatalogItem[] }>;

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

export interface DrugIntakeDraftStore {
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
  ): Promise<IntakeDraft>;

  getDraft(
    scope: ResourceScope,
    draftId: string,
  ): Promise<IntakeDraft | undefined>;

  listDrafts(
    scope: ResourceScope,
    limit?: number,
  ): Promise<IntakeDraft[]>;

  postDraft(
    scope: ResourceScope,
    input: PostIntakeInput,
    actor: ActorContext,
    correlationId: string,
  ): Promise<IntakePostingReceipt>;
}
