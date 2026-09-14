import { describe, expect, it } from "vitest";
import {
  bindDispenseLineToMappedErpItem,
  clinicalDrugErpMappingUiCopy,
  confirmClinicalDrugErpMappingSchema,
  nextMappingVersion,
  resolveClinicalDrugErpMapping,
  type ClinicalDrugErpMappingRecord,
} from "./clinical-drug-erp-mapping.js";
import type { DispenseLineConfirmation } from "./dispensing.js";

const catalogItemId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";
const otherCatalogId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c102";

function mapping(
  overrides: Partial<ClinicalDrugErpMappingRecord> = {},
): ClinicalDrugErpMappingRecord {
  return {
    id: "map-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    catalogItemId,
    erpItemCode: "ACI0146-SYNTH-DRUG",
    specification: "0.25 g × 24 粒",
    baseStockUnit: "片",
    dispensingUnit: "tablet",
    unitConversionVersion: "synthetic-uom-v1",
    status: "ACTIVE",
    mappingVersion: 2,
    confirmedBy: "admin-1",
    confirmedAt: "2026-09-14T00:00:00.000Z",
    ...overrides,
  };
}

function confirmation(
  overrides: Partial<DispenseLineConfirmation> = {},
): DispenseLineConfirmation {
  return {
    lineId: "line-1",
    drugCode: "AMOX",
    drugDisplayName: "阿莫西林胶囊",
    erpItemCode: "ACI0146-SYNTH-DRUG",
    requestedQuantity: "10",
    requestedUnit: "片",
    selectedBatchId: "batch-safe",
    selectedExpiryDate: "2026-12-01",
    actualBaseQuantity: "10",
    fefoAllocationIdentity: {
      sourceVersion: "erp-synthetic-v1",
      validUntil: "2026-09-06T16:35:00.000Z",
      asOfDate: "2026-09-07",
      batchId: "batch-safe",
      batchNumber: "LOT-SAFE",
      warehouseCode: "WH-A",
      expiryDate: "2026-12-01",
      allocatedBaseQuantity: "10",
      baseStockUnit: "片",
      conversionTableVersion: "synthetic-uom-v1",
    },
    ...overrides,
  };
}

describe("resolveClinicalDrugErpMapping", () => {
  it("returns UNIQUE for one ACTIVE mapping in the same clinic", () => {
    expect(
      resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [mapping()],
      }),
    ).toMatchObject({
      outcome: "UNIQUE",
      mapping: { erpItemCode: "ACI0146-SYNTH-DRUG", mappingVersion: 2 },
      message: clinicalDrugErpMappingUiCopy.unique,
    });
  });

  it("returns NOT_MAPPED when no rows exist and does not guess from names", () => {
    expect(
      resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [],
      }),
    ).toEqual({
      outcome: "NOT_MAPPED",
      message: clinicalDrugErpMappingUiCopy.notMapped,
    });
  });

  it("ignores another catalog item even when the Chinese name would collide", () => {
    expect(
      resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [mapping({ catalogItemId: otherCatalogId })],
      }),
    ).toMatchObject({ outcome: "NOT_MAPPED" });
  });

  it("returns INACTIVE when the only rows are deactivated", () => {
    expect(
      resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [mapping({ status: "INACTIVE" })],
      }),
    ).toMatchObject({
      outcome: "INACTIVE",
      message: clinicalDrugErpMappingUiCopy.inactive,
    });
  });

  it("fails closed when two ACTIVE mappings exist", () => {
    expect(
      resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [
          mapping({ id: "map-1" }),
          mapping({ id: "map-2", erpItemCode: "OTHER-ITEM" }),
        ],
      }),
    ).toMatchObject({
      outcome: "AMBIGUOUS",
      message: clinicalDrugErpMappingUiCopy.ambiguous,
    });
  });
});

describe("bindDispenseLineToMappedErpItem", () => {
  it("stamps mapping version onto a unique bind", () => {
    const bound = bindDispenseLineToMappedErpItem({
      catalogItemId,
      confirmation: confirmation(),
      resolution: resolveClinicalDrugErpMapping({
        catalogItemId,
        rows: [mapping()],
      }),
    });
    expect(bound).toMatchObject({
      allowed: true,
      line: {
        erpItemCode: "ACI0146-SYNTH-DRUG",
        mappingId: "map-1",
        mappingVersion: 2,
        mappingSpecification: "0.25 g × 24 粒",
      },
    });
  });

  it("rejects a typed ERP code that does not match the confirmed mapping", () => {
    expect(
      bindDispenseLineToMappedErpItem({
        catalogItemId,
        confirmation: confirmation({ erpItemCode: "PARACETAMOL" }),
        resolution: resolveClinicalDrugErpMapping({
          catalogItemId,
          rows: [mapping()],
        }),
      }),
    ).toMatchObject({
      allowed: false,
      code: "DRUG_ERP_MAPPING_MISMATCH",
    });
  });

  it("rejects inventory dispense when unmapped even if a code was typed", () => {
    expect(
      bindDispenseLineToMappedErpItem({
        catalogItemId,
        confirmation: confirmation(),
        resolution: resolveClinicalDrugErpMapping({
          catalogItemId,
          rows: [],
        }),
      }),
    ).toMatchObject({
      allowed: false,
      code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED",
    });
  });

  it("rejects inventory dispense without a catalog item id", () => {
    expect(
      bindDispenseLineToMappedErpItem({
        confirmation: confirmation(),
        resolution: resolveClinicalDrugErpMapping({
          catalogItemId,
          rows: [mapping()],
        }),
      }),
    ).toMatchObject({
      allowed: false,
      code: "DRUG_ERP_MAPPING_CATALOG_REQUIRED",
    });
  });
});

describe("confirmClinicalDrugErpMappingSchema", () => {
  it("requires an explicit human confirmation flag and rejects name-only payloads", () => {
    expect(() =>
      confirmClinicalDrugErpMappingSchema.parse({
        catalogItemId,
        erpItemCode: "ACI0146-SYNTH-DRUG",
        specification: "0.25 g × 24 粒",
        baseStockUnit: "片",
        dispensingUnit: "tablet",
        unitConversionVersion: "synthetic-uom-v1",
        humanConfirmedUniqueMapping: true,
      }),
    ).not.toThrow();
    expect(() =>
      confirmClinicalDrugErpMappingSchema.parse({
        catalogItemId,
        erpItemCode: "ACI0146-SYNTH-DRUG",
        specification: "0.25 g × 24 粒",
        baseStockUnit: "片",
        dispensingUnit: "tablet",
        unitConversionVersion: "synthetic-uom-v1",
        chineseName: "阿莫西林",
        humanConfirmedUniqueMapping: true,
      }),
    ).toThrow();
    expect(() =>
      confirmClinicalDrugErpMappingSchema.parse({
        catalogItemId,
        erpItemCode: "ACI0146-SYNTH-DRUG",
        specification: "0.25 g × 24 粒",
        baseStockUnit: "片",
        dispensingUnit: "tablet",
        unitConversionVersion: "synthetic-uom-v1",
        humanConfirmedUniqueMapping: false,
      }),
    ).toThrow();
  });

  it("increments mapping version from the previous ACTIVE row", () => {
    expect(nextMappingVersion(undefined)).toBe(1);
    expect(nextMappingVersion(2)).toBe(3);
  });
});
