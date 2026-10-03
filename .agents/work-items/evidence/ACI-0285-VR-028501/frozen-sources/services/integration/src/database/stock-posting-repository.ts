import { createHash, randomUUID } from "node:crypto";
import type { StockPostingRecord } from "../domain/stock-posting.js";
import type {
  SaveStockPostingInput,
  StockPostingRepository,
  StockPostingRepositoryFindInput,
  StockPostingRepositoryIdempotencyInput,
  UpdateStockPostingInput,
} from "../ports/stock-posting.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface StockPostingRow {
  id: string;
  record_json: unknown;
}

function toRecord(row: StockPostingRow): StockPostingRecord {
  const record = row.record_json as StockPostingRecord;
  return { ...record, id: row.id };
}

export class PostgresStockPostingRepository implements StockPostingRepository {
  constructor(private readonly database: SqlExecutor) {}

  async listByEncounter(
    input: StockPostingRepositoryFindInput,
  ): Promise<StockPostingRecord[]> {
    const result = await this.database.query<StockPostingRow>(
      `SELECT id, record_json
       FROM stock_posting
       WHERE tenant_id = $1 AND clinic_id = $2
         AND encounter_id = $3 AND patient_id = $4
       ORDER BY created_at ASC`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
      ],
    );
    return result.rows.map(toRecord);
  }

  async findByIdempotencyKey(
    input: StockPostingRepositoryIdempotencyInput,
  ): Promise<StockPostingRecord | undefined> {
    const result = await this.database.query<StockPostingRow>(
      `SELECT id, record_json
       FROM stock_posting
       WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3`,
      [
        input.context.tenantId,
        input.context.clinicId,
        hashKey(input.idempotencyKey),
      ],
    );
    const row = result.rows[0];
    return row ? toRecord(row) : undefined;
  }

  async save(input: SaveStockPostingInput): Promise<StockPostingRecord> {
    const id = randomUUID();
    const record: StockPostingRecord = { id, ...input.record };
    await this.database.query(
      `INSERT INTO stock_posting (
         id, tenant_id, clinic_id, encounter_id, patient_id,
         idempotency_key_hash, record_json
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        id,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        hashKey(input.idempotencyKey),
        JSON.stringify(record),
      ],
    );
    return record;
  }

  async update(input: UpdateStockPostingInput): Promise<StockPostingRecord> {
    const current = await this.database.query<StockPostingRow>(
      `SELECT id, record_json
       FROM stock_posting
       WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3`,
      [input.postingId, input.context.tenantId, input.context.clinicId],
    );
    const row = current.rows[0];
    if (!row) {
      throw new Error("STOCK_POSTING_NOT_FOUND");
    }
    const updated: StockPostingRecord = { ...toRecord(row), ...input.patch };
    await this.database.query(
      `UPDATE stock_posting
       SET record_json = $1::jsonb, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND tenant_id = $3 AND clinic_id = $4`,
      [
        JSON.stringify(updated),
        input.postingId,
        input.context.tenantId,
        input.context.clinicId,
      ],
    );
    return updated;
  }
}
