import type { RequestContext } from "../domain/patient.js";
import type { DispenseVerificationRecord } from "../domain/dispensing.js";

export interface FindDispenseVerificationInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
}

export interface FindDispenseVerificationByIdempotencyInput {
  context: RequestContext;
  idempotencyKey: string;
}

export interface SaveDispenseVerificationInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  idempotencyKey: string;
  record: Omit<DispenseVerificationRecord, "id">;
}

export interface UpdateDispenseVerificationStockInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  stockPostingStatus: DispenseVerificationRecord["stockPostingStatus"];
  stockMutated: boolean;
}

export interface DispenseVerificationRepository {
  findByEncounter(
    input: FindDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord | undefined>;
  findByIdempotencyKey(
    input: FindDispenseVerificationByIdempotencyInput,
  ): Promise<DispenseVerificationRecord | undefined>;
  save(
    input: SaveDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord>;
  updateStockFlags?(
    input: UpdateDispenseVerificationStockInput,
  ): Promise<DispenseVerificationRecord>;
}
