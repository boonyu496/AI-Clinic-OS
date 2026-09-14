import { randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";
import {
  nextMappingVersion,
  type ClinicalDrugErpMappingRecord,
} from "../../domain/clinical-drug-erp-mapping.js";
import type {
  ClinicalDrugErpMappingAuditInput,
  ClinicalDrugErpMappingRepository,
  ConfirmClinicalDrugErpMappingCommand,
  DeactivateClinicalDrugErpMappingCommand,
} from "../../ports/clinical-drug-erp-mapping-repository.js";

function clone(
  record: ClinicalDrugErpMappingRecord,
): ClinicalDrugErpMappingRecord {
  return { ...record };
}

function sameScope(
  record: ClinicalDrugErpMappingRecord,
  tenantId: string,
  clinicId: string,
): boolean {
  return record.tenantId === tenantId && record.clinicId === clinicId;
}

export class InMemoryClinicalDrugErpMappingRepository implements ClinicalDrugErpMappingRepository {
  readonly records: ClinicalDrugErpMappingRecord[] = [];
  readonly audit: ClinicalDrugErpMappingAuditInput[] = [];

  seed(record: ClinicalDrugErpMappingRecord): void {
    this.records.push(clone(record));
  }

  async listForCatalogItem(
    scope: { tenantId: string; clinicId: string },
    catalogItemId: string,
  ): Promise<ClinicalDrugErpMappingRecord[]> {
    return this.records
      .filter(
        (record) =>
          sameScope(record, scope.tenantId, scope.clinicId) &&
          record.catalogItemId === catalogItemId,
      )
      .map(clone);
  }

  async listForClinic(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ClinicalDrugErpMappingRecord[]> {
    return this.records
      .filter((record) => sameScope(record, scope.tenantId, scope.clinicId))
      .map(clone);
  }

  async confirm(
    command: ConfirmClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord> {
    const { tenantId, clinicId } = command.scope;
    const attempted: ClinicalDrugErpMappingAuditInput = {
      tenantId,
      clinicId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
      outcome: "ATTEMPTED",
      catalogItemId: command.catalogItemId,
      erpItemCode: command.erpItemCode,
    };
    this.audit.push(attempted);

    const clinicRows = this.records.filter((record) =>
      sameScope(record, tenantId, clinicId),
    );
    const erpTaken = clinicRows.find(
      (record) =>
        record.status === "ACTIVE" &&
        record.erpItemCode === command.erpItemCode &&
        record.catalogItemId !== command.catalogItemId,
    );
    if (erpTaken) {
      this.audit.push({
        ...attempted,
        outcome: "FAILED",
        failureCode: "ERP_ITEM_ALREADY_MAPPED",
        mappingId: erpTaken.id,
      });
      throw new AppError(
        409,
        "ERP_ITEM_ALREADY_MAPPED",
        "该 ERP 商品已映射到本诊所另一临床药品。",
        false,
      );
    }

    const previousActive = clinicRows.find(
      (record) =>
        record.status === "ACTIVE" &&
        record.catalogItemId === command.catalogItemId,
    );
    if (previousActive) {
      previousActive.status = "INACTIVE";
    }

    const confirmedAt = command.now.toISOString();
    const created: ClinicalDrugErpMappingRecord = {
      id: randomUUID(),
      tenantId,
      clinicId,
      catalogItemId: command.catalogItemId,
      erpItemCode: command.erpItemCode,
      specification: command.specification,
      baseStockUnit: command.baseStockUnit,
      dispensingUnit: command.dispensingUnit,
      unitConversionVersion: command.unitConversionVersion,
      status: "ACTIVE",
      mappingVersion: nextMappingVersion(previousActive?.mappingVersion),
      confirmedBy: command.actorId,
      confirmedAt,
    };
    this.records.push(created);
    this.audit.push({
      tenantId,
      clinicId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      action: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
      outcome: "SUCCEEDED",
      mappingId: created.id,
      catalogItemId: created.catalogItemId,
      erpItemCode: created.erpItemCode,
      mappingVersion: created.mappingVersion,
    });
    return clone(created);
  }

  async deactivate(
    command: DeactivateClinicalDrugErpMappingCommand,
  ): Promise<ClinicalDrugErpMappingRecord> {
    const { tenantId, clinicId } = command.scope;
    const record = this.records.find(
      (item) =>
        item.id === command.mappingId &&
        sameScope(item, tenantId, clinicId),
    );
    if (!record) {
      throw new AppError(
        404,
        "DRUG_ERP_MAPPING_NOT_FOUND",
        "当前诊所未找到该药品映射。",
        false,
      );
    }
    this.audit.push({
      tenantId,
      clinicId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      action: "CLINICAL_DRUG_ERP_MAPPING_DEACTIVATE",
      outcome: "ATTEMPTED",
      mappingId: record.id,
      catalogItemId: record.catalogItemId,
      erpItemCode: record.erpItemCode,
      mappingVersion: record.mappingVersion,
    });
    record.status = "INACTIVE";
    this.audit.push({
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
    return clone(record);
  }
}

export class FailingClinicalDrugErpMappingRepository implements ClinicalDrugErpMappingRepository {
  async listForCatalogItem(): Promise<ClinicalDrugErpMappingRecord[]> {
    return [];
  }

  async listForClinic(): Promise<ClinicalDrugErpMappingRecord[]> {
    return [];
  }

  async confirm(): Promise<ClinicalDrugErpMappingRecord> {
    throw new Error("clinical drug ERP mapping audit unavailable");
  }

  async deactivate(): Promise<ClinicalDrugErpMappingRecord> {
    throw new Error("clinical drug ERP mapping audit unavailable");
  }
}

export function seededSynthDrugErpMapping(): InMemoryClinicalDrugErpMappingRepository {
  const repository = new InMemoryClinicalDrugErpMappingRepository();
  repository.seed({
    id: "map-synth-amox",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    erpItemCode: "SYNTH-DRUG-A",
    specification: "0.25 g × 24 粒",
    baseStockUnit: "片",
    dispensingUnit: "tablet",
    unitConversionVersion: "synthetic-uom-v1",
    status: "ACTIVE",
    mappingVersion: 1,
    confirmedBy: "admin-seed",
    confirmedAt: "2026-09-01T00:00:00.000Z",
  });
  return repository;
}
