import type { RequestContext } from "../domain/patient.js";
import type { StockPostingRecord } from "../domain/stock-posting.js";

export interface StockPostingRepositoryFindInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
}

export interface StockPostingRepositoryIdempotencyInput {
  context: RequestContext;
  idempotencyKey: string;
}

export interface SaveStockPostingInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  idempotencyKey: string;
  record: Omit<StockPostingRecord, "id">;
}

export interface UpdateStockPostingInput {
  context: RequestContext;
  postingId: string;
  patch: Partial<
    Pick<
      StockPostingRecord,
      | "status"
      | "stockMutated"
      | "erpDocumentId"
      | "fhirMedicationDispenseId"
      | "compensationErpDocumentId"
      | "updatedAt"
    >
  >;
}

export interface StockPostingRepository {
  listByEncounter(
    input: StockPostingRepositoryFindInput,
  ): Promise<StockPostingRecord[]>;
  findByIdempotencyKey(
    input: StockPostingRepositoryIdempotencyInput,
  ): Promise<StockPostingRecord | undefined>;
  save(input: SaveStockPostingInput): Promise<StockPostingRecord>;
  update(input: UpdateStockPostingInput): Promise<StockPostingRecord>;
}
