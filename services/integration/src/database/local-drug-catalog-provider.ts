import type {
  DrugCatalogItem,
  DrugCatalogStatus,
} from "../domain/drug-catalog.js";
import {
  parseDrugDoseProfile,
  type ClinicalDispensingUnit,
  type ClinicalStrengthUnit,
  type DrugDoseProfile,
} from "../domain/drug-dose.js";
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
  manufacturer?: string | null;
  inventory_source_item_code?: string | null;
  dosage_form: string | null;
  category: string | null;
  clinical_code: string | null;
  base_stock_unit: string;
  status: DrugCatalogStatus;
  source_system: "LOCAL_MVP";
  created_at: Date;
  updated_at: Date;
  strength_amount: string | null;
  strength_unit: ClinicalStrengthUnit | null;
  dispensing_unit: ClinicalDispensingUnit | null;
}

const SELECT_COLUMNS = `
  drug_catalog_item.id,
  drug_catalog_item.name,
  drug_catalog_item.generic_name,
  drug_catalog_item.brand_name,
  drug_catalog_item.specification,
  drug_catalog_item.manufacturer,
  drug_catalog_item.inventory_source_item_code,
  drug_catalog_item.dosage_form,
  drug_catalog_item.category,
  drug_catalog_item.clinical_code,
  drug_catalog_item.base_stock_unit,
  drug_catalog_item.status,
  drug_catalog_item.source_system,
  drug_catalog_item.created_at,
  drug_catalog_item.updated_at,
  drug_dose_profile.strength_amount,
  drug_dose_profile.strength_unit,
  drug_dose_profile.dispensing_unit`;

function optionalDoseProfile(
  row: DrugCatalogItemRow,
): DrugDoseProfile | undefined {
  const present = [
    row.strength_amount,
    row.strength_unit,
    row.dispensing_unit,
  ].filter((value) => value != null && value !== "");

  if (present.length === 0) {
    return undefined;
  }

  if (present.length !== 3) {
    throw new Error("药品剂量规格不完整，已拒绝猜测缺失字段。");
  }

  return parseDrugDoseProfile({
    strengthAmount: row.strength_amount,
    strengthUnit: row.strength_unit,
    dispensingUnit: row.dispensing_unit,
  });
}

function toDrugCatalogItem(row: DrugCatalogItemRow): DrugCatalogItem {
  const doseProfile = optionalDoseProfile(row);
  return {
    id: row.id,
    name: row.name,
    ...(row.generic_name ? { genericName: row.generic_name } : {}),
    ...(row.brand_name ? { brandName: row.brand_name } : {}),
    ...(row.specification ? { specification: row.specification } : {}),
    ...(row.manufacturer ? { manufacturer: row.manufacturer } : {}),
    ...(row.inventory_source_item_code
      ? { inventoryItemCode: row.inventory_source_item_code }
      : {}),
    ...(row.dosage_form ? { dosageForm: row.dosage_form } : {}),
    ...(row.category ? { category: row.category } : {}),
    ...(row.clinical_code ? { clinicalCode: row.clinical_code } : {}),
    baseStockUnit: row.base_stock_unit,
    status: row.status,
    sourceSystem: row.source_system,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(doseProfile ? { doseProfile } : {}),
  };
}

export class LocalDrugCatalogProvider implements DrugCatalogReader {
  constructor(private readonly database: DrugCatalogSqlExecutor) {}

  async search(input: DrugCatalogSearchInput): Promise<DrugCatalogItem[]> {
    const result = await this.database.query<DrugCatalogItemRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM drug_catalog_item
       LEFT JOIN drug_dose_profile
         ON drug_dose_profile.tenant_id = drug_catalog_item.tenant_id
        AND drug_dose_profile.clinic_id = drug_catalog_item.clinic_id
        AND drug_dose_profile.drug_catalog_item_id = drug_catalog_item.id
       WHERE drug_catalog_item.tenant_id = $1
         AND drug_catalog_item.clinic_id = $2
         AND (
           $3::text IS NULL
           OR drug_catalog_item.name ILIKE '%' || $3 || '%'
           OR drug_catalog_item.generic_name ILIKE '%' || $3 || '%'
           OR drug_catalog_item.brand_name ILIKE '%' || $3 || '%'
           OR drug_catalog_item.search_terms ILIKE '%' || $3 || '%'
         )
       ORDER BY
         CASE drug_catalog_item.status WHEN 'ACTIVE' THEN 0 WHEN 'INACTIVE' THEN 1 ELSE 2 END,
         drug_catalog_item.name ASC,
         drug_catalog_item.id ASC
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
       LEFT JOIN drug_dose_profile
         ON drug_dose_profile.tenant_id = drug_catalog_item.tenant_id
        AND drug_dose_profile.clinic_id = drug_catalog_item.clinic_id
        AND drug_dose_profile.drug_catalog_item_id = drug_catalog_item.id
       WHERE drug_catalog_item.tenant_id = $1
         AND drug_catalog_item.clinic_id = $2
         AND drug_catalog_item.id = $3`,
      [scope.tenantId, scope.clinicId, drugId],
    );

    const row = result.rows[0];
    return row ? toDrugCatalogItem(row) : undefined;
  }
}
