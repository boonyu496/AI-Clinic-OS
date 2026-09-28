import { createHash, randomUUID } from "node:crypto";
import {
  evaluateStockPosting,
  type StockPostingRecord,
} from "../../domain/stock-posting.js";
import { AppError } from "../../errors.js";
import type {
  SaveStockPostingInput,
  ReserveStockPostingInput,
  ReserveStockPostingResult,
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

  async reserve(
    input: ReserveStockPostingInput,
  ): Promise<ReserveStockPostingResult> {
    // No await before the reservation is visible to concurrent callers.
    const key = scopeKey(
      input.context.tenantId,
      input.context.clinicId,
      hashKey(input.idempotencyKey),
    );
    const replay = this.byIdempotency.get(key);
    if (replay) {
      if (
        replay.encounterId !== input.encounterId ||
        replay.patientId !== input.patientId ||
        replay.payloadHash !== input.record.payloadHash
      ) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSE",
          "同一幂等键不能用于不同的库存过账内容。",
          false,
        );
      }
      return { kind: "REPLAY", record: replay };
    }
    const encounterKey = scopeKey(
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
    );
    const existing = [...(this.byEncounter.get(encounterKey) ?? [])];
    const gate = evaluateStockPosting({
      verification: input.verification,
      postings: existing,
      command: input.command,
    });
    if (!gate.allowed) throw new AppError(409, gate.code, gate.message, false);
    const record: StockPostingRecord = { id: randomUUID(), ...input.record };
    this.byEncounter.set(encounterKey, [...existing, record]);
    this.byId.set(record.id, record);
    this.byIdempotency.set(key, record);
    return { kind: "RESERVED", record, existing };
  }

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
