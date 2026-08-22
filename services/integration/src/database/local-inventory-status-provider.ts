import type { ResourceScope } from "../domain/authorization.js";
import {
  inventoryStatusSourceLabel,
  localInventoryStatusSourceSystem,
  type InventoryStatusSnapshot,
  type InventoryStatusSourceSystem,
  type ReportedInventoryStatus,
} from "../domain/inventory-status.js";
import type { InventoryStatusReader } from "../ports/inventory-status-reader.js";

export interface InventoryStatusSqlExecutor {
  query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface InventoryStatusSnapshotRow {
  reported_status: ReportedInventoryStatus;
  source_system: InventoryStatusSourceSystem;
  source_updated_at: Date;
  valid_until: Date;
}

function isoOrUndefined(value: Date): string | undefined {
  return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
}

export class LocalInventoryStatusProvider implements InventoryStatusReader {
  constructor(
    private readonly database: InventoryStatusSqlExecutor,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async findByDrugId(
    scope: ResourceScope,
    drugId: string,
  ): Promise<InventoryStatusSnapshot> {
    const evaluatedAt = this.now();

    try {
      const result = await this.database.query<InventoryStatusSnapshotRow>(
        `SELECT
           reported_status,
           source_system,
           source_updated_at,
           valid_until
         FROM inventory_status_snapshot
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND drug_catalog_item_id = $3
         LIMIT 1`,
        [scope.tenantId, scope.clinicId, drugId],
      );
      const row = result.rows[0];

      if (!row) {
        return {
          drugId,
          status: "NOT_TRACKED",
          source: null,
          sourceUpdatedAt: null,
          validUntil: null,
          evaluatedAt: evaluatedAt.toISOString(),
        };
      }

      const sourceUpdatedAt = isoOrUndefined(row.source_updated_at);
      const validUntil = isoOrUndefined(row.valid_until);
      const sourceIsSupported =
        row.source_system === localInventoryStatusSourceSystem;
      const statusIsSupported =
        row.reported_status === "IN_STOCK" ||
        row.reported_status === "OUT_OF_STOCK";

      if (
        !sourceUpdatedAt ||
        !validUntil ||
        !sourceIsSupported ||
        !statusIsSupported ||
        row.valid_until.getTime() <= evaluatedAt.getTime()
      ) {
        return this.unavailable(drugId, evaluatedAt);
      }

      return {
        drugId,
        status: row.reported_status,
        source: {
          system: row.source_system,
          label: inventoryStatusSourceLabel(row.source_system),
        },
        sourceUpdatedAt,
        validUntil,
        evaluatedAt: evaluatedAt.toISOString(),
      };
    } catch {
      return this.unavailable(drugId, evaluatedAt);
    }
  }

  private unavailable(
    drugId: string,
    evaluatedAt: Date,
  ): InventoryStatusSnapshot {
    return {
      drugId,
      status: "UNAVAILABLE",
      source: null,
      sourceUpdatedAt: null,
      validUntil: null,
      evaluatedAt: evaluatedAt.toISOString(),
    };
  }
}
