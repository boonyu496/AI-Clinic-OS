import { createHash } from "node:crypto";
import type { FontSizePreference } from "../domain/display-preferences.js";
import type {
  DisplayPreferencesRecord,
  DisplayPreferencesRepository,
  DisplayPreferencesScope,
  SaveDisplayPreferencesInput,
} from "../ports/display-preferences-repository.js";
import { DisplayPreferencesIdempotencyConflictError } from "../ports/display-preferences-repository.js";
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";

function mapRecord(row: Record<string, unknown>): DisplayPreferencesRecord {
  return {
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    staffId: String(row.user_id),
    fontSize: String(row.font_size) as FontSizePreference,
    version: Number(row.version),
    updatedAt: new Date(row.updated_at as string),
  };
}

export class PostgresDisplayPreferencesRepository implements DisplayPreferencesRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async find(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferencesRecord | undefined> {
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT tenant_id, clinic_id, user_id, font_size, version, updated_at
       FROM staff_display_preference
       WHERE tenant_id = $1 AND clinic_id = $2 AND user_id = $3`,
      [scope.tenantId, scope.clinicId, scope.staffId],
    );
    return result.rows[0] ? mapRecord(result.rows[0]) : undefined;
  }

  async save(
    input: SaveDisplayPreferencesInput,
  ): Promise<DisplayPreferencesRecord | undefined> {
    return this.database.transaction(async (transaction) => {
      const idempotencyKeyHash = createHash("sha256")
        .update(input.idempotencyKey)
        .digest("hex");
      const requestHash = createHash("sha256")
        .update(
          JSON.stringify({
            fontSize: input.fontSize,
            expectedVersion: input.expectedVersion,
          }),
        )
        .digest("hex");
      await transaction.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`${input.tenantId}:${input.clinicId}:${input.staffId}`],
      );
      const replay = await transaction.query<Record<string, unknown>>(
        `SELECT request_hash, tenant_id, clinic_id, user_id,
                result_font_size AS font_size, result_version AS version,
                result_updated_at AS updated_at
         FROM staff_display_preference_operation
         WHERE tenant_id = $1 AND clinic_id = $2 AND user_id = $3
           AND idempotency_key_hash = $4`,
        [input.tenantId, input.clinicId, input.staffId, idempotencyKeyHash],
      );
      if (replay.rows[0]) {
        if (replay.rows[0].request_hash !== requestHash) {
          throw new DisplayPreferencesIdempotencyConflictError();
        }
        return mapRecord(replay.rows[0]);
      }

      const result = await transaction.query<Record<string, unknown>>(
        `WITH updated AS (
         UPDATE staff_display_preference
         SET font_size = $4, version = version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $1 AND clinic_id = $2 AND user_id = $3
           AND version = $5
         RETURNING tenant_id, clinic_id, user_id, font_size, version, updated_at
       ), inserted AS (
         INSERT INTO staff_display_preference (
           tenant_id, clinic_id, user_id, font_size, version
         )
         SELECT $1, $2, $3, $4, 1
         WHERE $5 = 0
           AND NOT EXISTS (
             SELECT 1 FROM staff_display_preference
             WHERE tenant_id = $1 AND clinic_id = $2 AND user_id = $3
           )
         ON CONFLICT DO NOTHING
         RETURNING tenant_id, clinic_id, user_id, font_size, version, updated_at
       )
       SELECT * FROM updated
       UNION ALL
       SELECT * FROM inserted`,
        [
          input.tenantId,
          input.clinicId,
          input.staffId,
          input.fontSize,
          input.expectedVersion,
        ],
      );
      if (!result.rows[0]) return undefined;
      const saved = mapRecord(result.rows[0]);
      await transaction.query(
        `INSERT INTO staff_display_preference_operation (
           tenant_id, clinic_id, user_id, idempotency_key_hash, request_hash,
           result_font_size, result_version, result_updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          input.tenantId,
          input.clinicId,
          input.staffId,
          idempotencyKeyHash,
          requestHash,
          saved.fontSize,
          saved.version,
          saved.updatedAt,
        ],
      );
      return saved;
    });
  }
}
