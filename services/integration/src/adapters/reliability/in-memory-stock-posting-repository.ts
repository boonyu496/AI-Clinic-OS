import { createHash, randomUUID } from "node:crypto";
import type { StockPostingRecord } from "../../domain/stock-posting.js";
import type {
  SaveStockPostingInput,
  StockPostingRepository,
  StockPostingRepositoryFindInput,
  StockPostingRepositoryIdempotencyInput,
  UpdateStockPostingInput,
} from "../../ports/stock-posting.js";

function scopeKey(tenantId: string, clinicId: string, part: string): string {
  return `${tenantId}:${clinicId}:${part}`;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class InMemoryStockPostingRepository implements StockPostingRepository {
  private readonly byEncounter = new Map<string, StockPostingRecord[]>();
  private readonly byId = new Map<string, StockPostingRecord>();
  private readonly byIdempotency = new Map<string, StockPostingRecord>();

  async listByEncounter(
    input: StockPostingRepositoryFindInput,
  ): Promise<StockPostingRecord[]> {
    return [
      ...(this.byEncounter.get(
        scopeKey(
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
        ),
      ) ?? []),
    ];
  }

  async findByIdempotencyKey(
    input: StockPostingRepositoryIdempotencyInput,
  ): Promise<StockPostingRecord | undefined> {
    return this.byIdempotency.get(
      scopeKey(
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ),
    );
  }

  async save(input: SaveStockPostingInput): Promise<StockPostingRecord> {
    const record: StockPostingRecord = {
      id: randomUUID(),
      ...input.record,
    };
    const encounterKey = scopeKey(
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
    );
    const current = this.byEncounter.get(encounterKey) ?? [];
    this.byEncounter.set(encounterKey, [...current, record]);
    this.byId.set(record.id, record);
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

  async update(input: UpdateStockPostingInput): Promise<StockPostingRecord> {
    const current = this.byId.get(input.postingId);
    if (!current) {
      throw new Error("STOCK_POSTING_NOT_FOUND");
    }
    const updated: StockPostingRecord = { ...current, ...input.patch };
    this.byId.set(updated.id, updated);
    for (const [key, rows] of this.byEncounter) {
      this.byEncounter.set(
        key,
        rows.map((row) => (row.id === updated.id ? updated : row)),
      );
    }
    for (const [key, row] of this.byIdempotency) {
      if (row.id === updated.id) this.byIdempotency.set(key, updated);
    }
    return updated;
  }
}
