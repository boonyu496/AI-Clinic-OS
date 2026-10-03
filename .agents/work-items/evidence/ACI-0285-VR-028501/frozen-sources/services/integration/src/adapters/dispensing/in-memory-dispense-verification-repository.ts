import { createHash, randomUUID } from "node:crypto";
import type { DispenseVerificationRecord } from "../../domain/dispensing.js";
import type {
  DispenseVerificationRepository,
  FindDispenseVerificationByIdempotencyInput,
  FindDispenseVerificationInput,
  SaveDispenseVerificationInput,
  UpdateDispenseVerificationStockInput,
} from "../../ports/dispense-verification-repository.js";

function scopeKey(tenantId: string, clinicId: string, part: string): string {
  return `${tenantId}:${clinicId}:${part}`;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class InMemoryDispenseVerificationRepository implements DispenseVerificationRepository {
  private readonly byEncounter = new Map<string, DispenseVerificationRecord>();
  private readonly byIdempotency = new Map<
    string,
    DispenseVerificationRecord
  >();

  async findByEncounter(
    input: FindDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    return this.byEncounter.get(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
    );
  }

  async findByIdempotencyKey(
    input: FindDispenseVerificationByIdempotencyInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    return this.byIdempotency.get(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ),
    );
  }

  async save(
    input: SaveDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord> {
    const record: DispenseVerificationRecord = {
      id: randomUUID(),
      ...input.record,
    };
    this.byEncounter.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
      record,
    );
    this.byIdempotency.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ),
      record,
    );
    return record;
  }

  async updateStockFlags(
    input: UpdateDispenseVerificationStockInput,
  ): Promise<DispenseVerificationRecord> {
    const current = await this.findByEncounter(input);
    if (!current) {
      throw new Error("DISPENSE_VERIFICATION_NOT_FOUND");
    }
    const updated: DispenseVerificationRecord = {
      ...current,
      stockPostingStatus: input.stockPostingStatus,
      stockMutated: input.stockMutated,
    };
    this.byEncounter.set(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
      ),
      updated,
    );
    for (const [key, row] of this.byIdempotency) {
      if (row.id === updated.id) this.byIdempotency.set(key, updated);
    }
    return updated;
  }
}
