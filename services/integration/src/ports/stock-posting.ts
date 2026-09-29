import type { RequestContext } from "../domain/patient.js";
import type {
  StockPostingInput,
  StockPostingRecord,
} from "../domain/stock-posting.js";
import type { DispenseVerificationRecord } from "../domain/dispensing.js";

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

export interface ReserveStockPostingInput extends SaveStockPostingInput {
  verification: DispenseVerificationRecord;
  command: StockPostingInput;
}

export type ReserveStockPostingResult =
  | {
      kind: "RESERVED";
      record: StockPostingRecord;
      existing: StockPostingRecord[];
    }
  | { kind: "REPLAY"; record: StockPostingRecord };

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
      | "failureCode"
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
  reserve(input: ReserveStockPostingInput): Promise<ReserveStockPostingResult>;
  update(input: UpdateStockPostingInput): Promise<StockPostingRecord>;
}
