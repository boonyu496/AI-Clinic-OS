import { randomUUID } from "node:crypto";
import type {
  DisplayPreferenceAuditInput,
  DisplayPreferenceRecord,
  DisplayPreferencesRepository,
  DisplayPreferencesScope,
} from "../domain/display-preferences.js";
import { fontScaleIdSchema } from "../domain/display-preferences.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface DisplayPreferenceRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  principal_id: string;
  font_scale: string;
  version: number;
  last_idempotency_key: string;
  last_correlation_id: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toRecord(row: DisplayPreferenceRow): DisplayPreferenceRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    principalId: row.principal_id,
    fontScale: fontScaleIdSchema.parse(row.font_scale),
    version: row.version,
    lastIdempotencyKey: row.last_idempotency_key,
    lastCorrelationId: row.last_correlation_id,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class PostgresDisplayPreferencesRepository implements DisplayPreferencesRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findByPrincipal(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferenceRecord | null> {
    const result = await this.database.query<DisplayPreferenceRow>(
      `SELECT
        id, tenant_id, clinic_id, principal_id, font_scale, version,
        last_idempotency_key, last_correlation_id, created_at, updated_at
      FROM display_preference
      WHERE tenant_id = $1 AND clinic_id = $2 AND principal_id = $3`,
      [scope.tenantId, scope.clinicId, scope.principalId],
    );
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async saveWithAudit(input: {
    record: DisplayPreferenceRecord;
    audit: DisplayPreferenceAuditInput;
  }): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await upsertPreference(transaction, input.record);
      await insertAudit(transaction, input.audit);
    });
  }
}

async function upsertPreference(
  database: SqlExecutor,
  record: DisplayPreferenceRecord,
): Promise<void> {
  await database.query(
    `INSERT INTO display_preference (
      id, tenant_id, clinic_id, principal_id, font_scale, version,
      last_idempotency_key, last_correlation_id, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (tenant_id, clinic_id, principal_id)
    DO UPDATE SET
      font_scale = EXCLUDED.font_scale,
      version = EXCLUDED.version,
      last_idempotency_key = EXCLUDED.last_idempotency_key,
      last_correlation_id = EXCLUDED.last_correlation_id,
      updated_at = EXCLUDED.updated_at`,
    [
      record.id,
      record.tenantId,
      record.clinicId,
      record.principalId,
      record.fontScale,
      record.version,
      record.lastIdempotencyKey,
      record.lastCorrelationId,
      record.createdAt,
      record.updatedAt,
    ],
  );
}

async function insertAudit(
  database: SqlExecutor,
  audit: DisplayPreferenceAuditInput,
): Promise<void> {
  await database.query(
    `INSERT INTO display_preference_audit_event (
      id, tenant_id, clinic_id, principal_id, actor_id, actor_role,
      event_type, font_scale, version, correlation_id, resource_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      randomUUID(),
      audit.tenantId,
      audit.clinicId,
      audit.principalId,
      audit.actorId,
      audit.actorRole,
      audit.eventType,
      audit.fontScale,
      audit.version,
      audit.correlationId,
      audit.resourceHash,
    ],
  );
}

export class InMemoryDisplayPreferencesRepository implements DisplayPreferencesRepository {
  private readonly rows = new Map<string, DisplayPreferenceRecord>();
  readonly audits: DisplayPreferenceAuditInput[] = [];
  failAudit = false;

  private key(scope: DisplayPreferencesScope): string {
    return `${scope.tenantId}:${scope.clinicId}:${scope.principalId}`;
  }

  async findByPrincipal(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferenceRecord | null> {
    return this.rows.get(this.key(scope)) ?? null;
  }

  async saveWithAudit(input: {
    record: DisplayPreferenceRecord;
    audit: DisplayPreferenceAuditInput;
  }): Promise<void> {
    if (this.failAudit) {
      throw new Error("audit unavailable");
    }
    this.rows.set(this.key(input.record), { ...input.record });
    this.audits.push(input.audit);
  }
}
