import { createHash, randomUUID } from "node:crypto";
import type { DispenseVerificationRecord } from "../domain/dispensing.js";
import type {
  DispenseVerificationRepository,
  FindDispenseVerificationByIdempotencyInput,
  FindDispenseVerificationInput,
  SaveDispenseVerificationInput,
  UpdateDispenseVerificationStockInput,
} from "../ports/dispense-verification-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface DispenseVerificationRow {
  id: string;
  record_json: unknown;
}

function toRecord(row: DispenseVerificationRow): DispenseVerificationRecord {
  const record = row.record_json as DispenseVerificationRecord;
  return { ...record, id: row.id };
}

export class PostgresDispenseVerificationRepository implements DispenseVerificationRepository {
  constructor(private readonly database: SqlExecutor) {}

  async findByEncounter(
    input: FindDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    const result = await this.database.query<DispenseVerificationRow>(
      `SELECT id, record_json
       FROM dispense_verification
       WHERE tenant_id = $1 AND clinic_id = $2
         AND encounter_id = $3 AND patient_id = $4`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
      ],
    );
    const row = result.rows[0];
    return row ? toRecord(row) : undefined;
  }

  async findByIdempotencyKey(
    input: FindDispenseVerificationByIdempotencyInput,
  ): Promise<DispenseVerificationRecord | undefined> {
    const result = await this.database.query<DispenseVerificationRow>(
      `SELECT id, record_json
       FROM dispense_verification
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

  async save(
    input: SaveDispenseVerificationInput,
  ): Promise<DispenseVerificationRecord> {
    const id = randomUUID();
    const record: DispenseVerificationRecord = { id, ...input.record };
    await this.database.query(
      `INSERT INTO dispense_verification (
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
    await this.database.query(
      `UPDATE dispense_verification
       SET record_json = $1::jsonb, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND tenant_id = $3 AND clinic_id = $4`,
      [
        JSON.stringify(updated),
        current.id,
        input.context.tenantId,
        input.context.clinicId,
      ],
    );
    return updated;
  }
}
