import { randomUUID } from "node:crypto";
import {
  nextMappingVersion,
  type ClinicalDrugErpMappingRecord,
} from "../domain/clinical-drug-erp-mapping.js";
import type { ClinicalDispensingUnit } from "../domain/drug-dose.js";
import { AppError } from "../errors.js";
import type {
  ClinicalDrugErpMappingAuditAction,
  ClinicalDrugErpMappingRepository,
  ConfirmClinicalDrugErpMappingCommand,
  DeactivateClinicalDrugErpMappingCommand,
} from "../ports/clinical-drug-erp-mapping-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface MappingRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  catalog_item_id: string;
  erp_item_code: string;
  specification: string;
  base_stock_unit: string;
  dispensing_unit: string;
  unit_conversion_version: string;
  status: "ACTIVE" | "INACTIVE";
  mapping_version: number;
  confirmed_by: string;
  confirmed_at: Date;
}

function mapRow(row: MappingRow): ClinicalDrugErpMappingRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    catalogItemId: row.catalog_item_id,
    erpItemCode: row.erp_item_code,
    specification: row.specification,
    baseStockUnit: row.base_stock_unit,
    dispensingUnit: row.dispensing_unit as ClinicalDispensingUnit,
    unitConversionVersion: row.unit_conversion_version,
    status: row.status,
    mappingVersion: row.mapping_version,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at.toISOString(),
  };
}

const SELECT_COLUMNS = `
  id, tenant_id, clinic_id, catalog_item_id, erp_item_code, specification,
  base_stock_unit, dispensing_unit, unit_conversion_version, status,
  mapping_version, confirmed_by, confirmed_at
`;

async function appendAudit(
  executor: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    actorRole: string;
    correlationId: string;
    action: ClinicalDrugErpMappingAuditAction;
    outcome: "ATTEMPTED" | "SUCCEEDED" | "FAILED";
    mappingId?: string;
    catalogItemId?: string;
    erpItemCode?: string;
    mappingVersion?: number;
    failureCode?: string;
  },
): Promise<void> {
  await executor.query(
    `INSERT INTO clinical_drug_erp_item_mapping_audit (
       id, tenant_id, clinic_id, event_type, actor_id, actor_role,
       correlation_id, mapping_id, catalog_item_id, erp_item_code,
       mapping_version, failure_code
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      `${input.action}:${input.outcome}`,
      input.actorId,
      input.actorRole,
      input.correlationId,
      input.mappingId ?? null,
      input.catalogItemId ?? null,
      input.erpItemCode ?? null,
      input.mappingVersion ?? null,
      input.failureCode ?? null,
    ],
  );
}

export class PostgresClinicalDrugErpMappingRepository implements ClinicalDrugErpMappingRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async listForCatalogItem(
    scope: { tenantId: string; clinicId: string },
    catalogItemId: string,
  ): Promise<ClinicalDrugErpMappingRecord[]> {
    const result = await this.database.query<MappingRow>(
      `SELECT ${SELECT_COLUMNS}
         FROM clinical_drug_erp_item_mapping
        WHERE tenant_id = $1 AND clinic_id = $2 AND catalog_item_id = $3
        ORDER BY mapping_version DESC`,
      [scope.tenantId, scope.clinicId, catalogItemId],
    );
    return result.rows.map(mapRow);
  }

  async listForClinic(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ClinicalDrugErpMappingRecord[]> {
    const result = await this.database.query<MappingRow>(
      `SELECT ${SELECT_COLUMNS}
         FROM clinical_drug_erp_item_mapping
        WHERE tenant_id = $1 AND clinic_id = $2
        ORDER BY updated_at DESC`,
      [scope.tenantId, scope.clinicId],
    );
    return result.rows.map(mapRow);
  }

  async confirm(
    command: ConfirmClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord> {
    try {
      return await this.database.transaction(async (transaction) => {
        const { tenantId, clinicId } = command.scope;
        await appendAudit(transaction, {
          tenantId,
          clinicId,
          actorId: command.actorId,
          actorRole: command.actorRole,
          correlationId: command.correlationId,
          action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
          outcome: "ATTEMPTED",
          catalogItemId: command.catalogItemId,
          erpItemCode: command.erpItemCode,
        });

        const erpTaken = await transaction.query<MappingRow>(
          `SELECT ${SELECT_COLUMNS}
             FROM clinical_drug_erp_item_mapping
            WHERE tenant_id = $1 AND clinic_id = $2
              AND erp_item_code = $3 AND status = 'ACTIVE'
              AND catalog_item_id <> $4
            LIMIT 1`,
          [tenantId, clinicId, command.erpItemCode, command.catalogItemId],
        );
        if (erpTaken.rows[0]) {
          await appendAudit(transaction, {
            tenantId,
            clinicId,
            actorId: command.actorId,
            actorRole: command.actorRole,
            correlationId: command.correlationId,
            action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
            outcome: "FAILED",
            failureCode: "ERP_ITEM_ALREADY_MAPPED",
            mappingId: erpTaken.rows[0].id,
            catalogItemId: command.catalogItemId,
            erpItemCode: command.erpItemCode,
          });
          throw new AppError(
            409,
            "ERP_ITEM_ALREADY_MAPPED",
            "该 ERP 商品已映射到本诊所另一临床药品。",
            false,
          );
        }

        const previous = await transaction.query<MappingRow>(
          `SELECT ${SELECT_COLUMNS}
             FROM clinical_drug_erp_item_mapping
            WHERE tenant_id = $1 AND clinic_id = $2
              AND catalog_item_id = $3 AND status = 'ACTIVE'
            LIMIT 1`,
          [tenantId, clinicId, command.catalogItemId],
        );
        if (previous.rows[0]) {
          await transaction.query(
            `UPDATE clinical_drug_erp_item_mapping
                SET status = 'INACTIVE', updated_at = CURRENT_TIMESTAMP
              WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3`,
            [previous.rows[0].id, tenantId, clinicId],
          );
        }

        const created = await transaction.query<MappingRow>(
          `INSERT INTO clinical_drug_erp_item_mapping (
             id, tenant_id, clinic_id, catalog_item_id, erp_item_code,
             specification, base_stock_unit, dispensing_unit,
             unit_conversion_version, status, mapping_version,
             confirmed_by, confirmed_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ACTIVE', $10, $11, $12)
           RETURNING ${SELECT_COLUMNS}`,
          [
            randomUUID(),
            tenantId,
            clinicId,
            command.catalogItemId,
            command.erpItemCode,
            command.specification,
            command.baseStockUnit,
            command.dispensingUnit,
            command.unitConversionVersion,
            nextMappingVersion(previous.rows[0]?.mapping_version),
            command.actorId,
            command.now,
          ],
        );
        const record = mapRow(created.rows[0]!);
        await appendAudit(transaction, {
          tenantId,
          clinicId,
          actorId: command.actorId,
          actorRole: command.actorRole,
          correlationId: command.correlationId,
          action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
          outcome: "SUCCEEDED",
          mappingId: record.id,
          catalogItemId: record.catalogItemId,
          erpItemCode: record.erpItemCode,
          mappingVersion: record.mappingVersion,
        });
        return record;
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DRUG_ERP_MAPPING_AUDIT_FAILED",
        "药品映射审计写入失败，映射未保存。",
        true,
      );
    }
  }

  async deactivate(
    command: DeactivateClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord> {
    try {
      return await this.database.transaction(async (transaction) => {
        const { tenantId, clinicId } = command.scope;
        const found = await transaction.query<MappingRow>(
          `SELECT ${SELECT_COLUMNS}
             FROM clinical_drug_erp_item_mapping
            WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
            LIMIT 1`,
          [command.mappingId, tenantId, clinicId],
        );
        const row = found.rows[0];
        if (!row) {
          throw new AppError(
            404,
            "DRUG_ERP_MAPPING_NOT_FOUND",
            "当前诊所未找到该药品映射。",
            false,
          );
        }
        await appendAudit(transaction, {
          tenantId,
          clinicId,
          actorId: command.actorId,
          actorRole: command.actorRole,
          correlationId: command.correlationId,
          action: "CLINICAL_DRUG_ERP_MAPPING_DEACTIVATE",
          outcome: "ATTEMPTED",
          mappingId: row.id,
          catalogItemId: row.catalog_item_id,
          erpItemCode: row.erp_item_code,
          mappingVersion: row.mapping_version,
        });
        const updated = await transaction.query<MappingRow>(
          `UPDATE clinical_drug_erp_item_mapping
              SET status = 'INACTIVE', updated_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
            RETURNING ${SELECT_COLUMNS}`,
          [command.mappingId, tenantId, clinicId],
        );
        const record = mapRow(updated.rows[0]!);
        await appendAudit(transaction, {
          tenantId,
          clinicId,
          actorId: command.actorId,
          actorRole: command.actorRole,
          correlationId: command.correlationId,
          action: "CLINICAL_DRUG_ERP_MAPPING_DEACTIVATE",
          outcome: "SUCCEEDED",
          mappingId: record.id,
          catalogItemId: record.catalogItemId,
          erpItemCode: record.erpItemCode,
          mappingVersion: record.mappingVersion,
        });
        return record;
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DRUG_ERP_MAPPING_AUDIT_FAILED",
        "药品映射审计写入失败，映射未停用。",
        true,
      );
    }
  }
}
