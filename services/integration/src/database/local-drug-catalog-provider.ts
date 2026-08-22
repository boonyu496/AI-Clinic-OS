import type {
  DrugCatalogItem,
  DrugCatalogStatus,
} from "../domain/drug-catalog.js";
import type { ResourceScope } from "../domain/authorization.js";
import type {
  DrugCatalogReader,
  DrugCatalogSearchInput,
} from "../ports/drug-catalog-reader.js";

export interface DrugCatalogSqlExecutor {
  query<Row>(
    text: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface DrugCatalogItemRow {
  id: string;
  name: string;
  generic_name: string | null;
  brand_name: string | null;
  specification: string | null;
  dosage_form: string | null;
  category: string | null;
  base_stock_unit: string;
  status: DrugCatalogStatus;
  source_system: "LOCAL_MVP";
  created_at: Date;
  updated_at: Date;
}

const SELECT_COLUMNS = `
  id,
  name,
  generic_name,
  brand_name,
  specification,
  dosage_form,
  category,
  base_stock_unit,
  status,
  source_system,
  created_at,
  updated_at`;

function toDrugCatalogItem(row: DrugCatalogItemRow): DrugCatalogItem {
  return {
    id: row.id,
    name: row.name,
    ...(row.generic_name ? { genericName: row.generic_name } : {}),
    ...(row.brand_name ? { brandName: row.brand_name } : {}),
    ...(row.specification ? { specification: row.specification } : {}),
    ...(row.dosage_form ? { dosageForm: row.dosage_form } : {}),
    ...(row.category ? { category: row.category } : {}),
    baseStockUnit: row.base_stock_unit,
    status: row.status,
    sourceSystem: row.source_system,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class LocalDrugCatalogProvider implements DrugCatalogReader {
  constructor(private readonly database: DrugCatalogSqlExecutor) {}

  async search(input: DrugCatalogSearchInput): Promise<DrugCatalogItem[]> {
    const result = await this.database.query<DrugCatalogItemRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM drug_catalog_item
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND (
           $3::text IS NULL
           OR name ILIKE '%' || $3 || '%'
           OR generic_name ILIKE '%' || $3 || '%'
           OR brand_name ILIKE '%' || $3 || '%'
           OR search_terms ILIKE '%' || $3 || '%'
         )
       ORDER BY
         CASE status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END,
         name ASC,
         id ASC
       LIMIT 50`,
      [input.scope.tenantId, input.scope.clinicId, input.query ?? null],
    );

    return result.rows.map(toDrugCatalogItem);
  }

  async findById(
    scope: ResourceScope,
    drugId: string,
  ): Promise<DrugCatalogItem | undefined> {
    const result = await this.database.query<DrugCatalogItemRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM drug_catalog_item
       WHERE tenant_id = $1
         AND clinic_id = $2
         AND id = $3`,
      [scope.tenantId, scope.clinicId, drugId],
    );

    const row = result.rows[0];
    return row ? toDrugCatalogItem(row) : undefined;
  }
}
