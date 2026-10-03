import { randomUUID } from "node:crypto";

export type MappingSyncStatus =
  | "PENDING"
  | "PROCESSING"
  | "SUCCEEDED"
  | "RETRY_SCHEDULED"
  | "DEAD_LETTER"
  | "MANUAL_REVIEW";

export interface IdMappingRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  resourceType: string;
  sourceSystem: string;
  sourceId: string;
  targetSystem: string;
  targetId: string;
  syncStatus: MappingSyncStatus;
  sourceVersion?: string;
  targetVersion?: string;
  lastCorrelationId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertIdMappingInput {
  tenantId: string;
  clinicId: string;
  resourceType: string;
  sourceSystem: string;
  sourceId: string;
  targetSystem: string;
  targetId: string;
  syncStatus: MappingSyncStatus;
  sourceVersion?: string;
  targetVersion?: string;
  correlationId: string;
}

interface MappingRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  resource_type: string;
  source_system: string;
  source_id: string;
  target_system: string;
  target_id: string;
  sync_status: MappingSyncStatus;
  source_version: string | null;
  target_version: string | null;
  last_correlation_id: string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface SqlExecutor {
  query<Row>(text: string, values: unknown[]): Promise<{ rows: Row[] }>;
}

const RETURNING_COLUMNS = `
  id,
  tenant_id,
  clinic_id,
  resource_type,
  source_system,
  source_id,
  target_system,
  target_id,
  sync_status,
  source_version,
  target_version,
  last_correlation_id,
  version,
  created_at,
  updated_at`;

function toRecord(row: MappingRow): IdMappingRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    resourceType: row.resource_type,
    sourceSystem: row.source_system,
    sourceId: row.source_id,
    targetSystem: row.target_system,
    targetId: row.target_id,
    syncStatus: row.sync_status,
    lastCorrelationId: row.last_correlation_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.source_version ? { sourceVersion: row.source_version } : {}),
    ...(row.target_version ? { targetVersion: row.target_version } : {}),
  };
}

export class IdMappingRepository {
  constructor(private readonly database: SqlExecutor) {}

  async upsert(input: UpsertIdMappingInput): Promise<IdMappingRecord> {
    const result = await this.database.query<MappingRow>(
      `INSERT INTO integration_id_mapping (
        id,
        tenant_id,
        clinic_id,
        resource_type,
        source_system,
        source_id,
        target_system,
        target_id,
        sync_status,
        source_version,
        target_version,
        last_correlation_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (
        tenant_id,
        clinic_id,
        resource_type,
        source_system,
        source_id,
        target_system
      ) DO UPDATE SET
        target_id = EXCLUDED.target_id,
        sync_status = EXCLUDED.sync_status,
        source_version = EXCLUDED.source_version,
        target_version = EXCLUDED.target_version,
        last_correlation_id = EXCLUDED.last_correlation_id,
        version = integration_id_mapping.version + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING ${RETURNING_COLUMNS}`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        input.resourceType,
        input.sourceSystem,
        input.sourceId,
        input.targetSystem,
        input.targetId,
        input.syncStatus,
        input.sourceVersion ?? null,
        input.targetVersion ?? null,
        input.correlationId,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("ID mapping upsert returned no row");
    }

    return toRecord(row);
  }

  async findBySource(
    tenantId: string,
    clinicId: string,
    resourceType: string,
    sourceSystem: string,
    sourceId: string,
    targetSystem: string,
  ): Promise<IdMappingRecord | undefined> {
    const result = await this.database.query<MappingRow>(
      `SELECT ${RETURNING_COLUMNS}
       FROM integration_id_mapping
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND resource_type = $3
         AND source_system = $4
         AND source_id = $5
         AND target_system = $6`,
      [tenantId, clinicId, resourceType, sourceSystem, sourceId, targetSystem],
    );
    const row = result.rows[0];
    return row ? toRecord(row) : undefined;
  }
}
