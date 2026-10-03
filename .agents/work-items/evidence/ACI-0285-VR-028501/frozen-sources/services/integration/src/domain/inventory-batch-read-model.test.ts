import { describe, expect, it } from "vitest";
import {
  buildFefoBatchReadModel,
  convertInventoryQuantityToBase,
  multiplyDecimalStrings,
  type ErpBatchInventorySnapshot,
  type InventoryUnitConversionTable,
} from "./inventory-batch-read-model.js";

const evaluatedAt = "2026-09-07T13:30:00.000Z";

function tabletTable(
  overrides: Partial<InventoryUnitConversionTable> = {},
): InventoryUnitConversionTable {
  return {
    version: "synthetic-uom-v1",
    erpItemCode: "SYNTH-DRUG-A",
    baseStockUnit: "片",
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    mappings: [
      { role: "PURCHASE", sourceUnit: "盒", factorToBase: "20" },
      { role: "DISPENSE", sourceUnit: "板", factorToBase: "10" },
      { role: "DISPENSE", sourceUnit: "片", factorToBase: "1" },
    ],
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<ErpBatchInventorySnapshot> = {},
): ErpBatchInventorySnapshot {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    erpItemCode: "SYNTH-DRUG-A",
    sourceSystem: "ERPNEXT_MARLEY",
    sourceVersion: "erp-synthetic-v1",
    sourceUpdatedAt: "2026-09-07T13:29:00.000Z",
    validUntil: "2026-09-07T13:35:00.000Z",
    unitConversionTable: tabletTable(),
    batches: [
      {
        batchId: "batch-later",
        batchNumber: "LOT-2027",
        warehouseCode: "WH-A",
        locationCode: "CABINET-2",
        expiryDate: "2027-01-31",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "20",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-earliest",
        batchNumber: "LOT-2026-10",
        warehouseCode: "WH-A",
        locationCode: "CABINET-1",
        expiryDate: "2026-10-31",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "5",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-expired",
        batchNumber: "LOT-OLD",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-06",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "100",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-quarantined",
        batchNumber: "LOT-Q",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-30",
        qualityStatus: "QUARANTINED",
        availableBaseQuantity: "100",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-recalled",
        batchNumber: "LOT-R",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-30",
        qualityStatus: "RECALLED",
        availableBaseQuantity: "100",
        baseStockUnit: "片",
      },
    ],
    ...overrides,
  };
}

describe("inventory unit conversion", () => {
  it("supports item-scoped box, blister and tablet mappings without a global ratio", () => {
    expect(
      convertInventoryQuantityToBase({
        table: tabletTable(),
        erpItemCode: "SYNTH-DRUG-A",
        role: "PURCHASE",
        quantity: "2",
        sourceUnit: "盒",
        evaluatedAt,
      }),
    ).toMatchObject({ outcome: "CONVERTED", baseQuantity: "40" });

    const anotherItem = tabletTable({
      version: "synthetic-uom-v2",
      erpItemCode: "SYNTH-DRUG-B",
      mappings: [
        { role: "PURCHASE", sourceUnit: "盒", factorToBase: "30" },
        { role: "DISPENSE", sourceUnit: "板", factorToBase: "15" },
        { role: "DISPENSE", sourceUnit: "片", factorToBase: "1" },
      ],
    });
    expect(
      convertInventoryQuantityToBase({
        table: anotherItem,
        erpItemCode: "SYNTH-DRUG-B",
        role: "PURCHASE",
        quantity: "2",
        sourceUnit: "盒",
        evaluatedAt,
      }),
    ).toMatchObject({ outcome: "CONVERTED", baseQuantity: "60" });
  });

  it("preserves exact decimal multiplication without binary floating point", () => {
    expect(multiplyDecimalStrings("0.2", "0.3")).toBe("0.06");
    expect(multiplyDecimalStrings("12.50", "0.04")).toBe("0.5");
  });

  it("fails closed for missing, conflicting, expired and cross-item mappings", () => {
    const missing = convertInventoryQuantityToBase({
      table: tabletTable(),
      erpItemCode: "SYNTH-DRUG-A",
      role: "DISPENSE",
      quantity: "1",
      sourceUnit: "盒",
      evaluatedAt,
    });
    expect(missing).toEqual({
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "MAPPING_MISSING",
    });

    const conflicting = convertInventoryQuantityToBase({
      table: tabletTable({
        mappings: [
          { role: "DISPENSE", sourceUnit: "板", factorToBase: "10" },
          { role: "DISPENSE", sourceUnit: "板", factorToBase: "12" },
        ],
      }),
      erpItemCode: "SYNTH-DRUG-A",
      role: "DISPENSE",
      quantity: "1",
      sourceUnit: "板",
      evaluatedAt,
    });
    expect(conflicting).toMatchObject({
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "MAPPING_CONFLICT",
    });

    expect(
      convertInventoryQuantityToBase({
        table: tabletTable({ expiresAt: "2026-09-07T13:00:00.000Z" }),
        erpItemCode: "SYNTH-DRUG-A",
        role: "DISPENSE",
        quantity: "1",
        sourceUnit: "板",
        evaluatedAt,
      }),
    ).toMatchObject({ reason: "TABLE_EXPIRED" });
    expect(
      convertInventoryQuantityToBase({
        table: tabletTable({ effectiveFrom: "2026-09-07T14:00:00.000Z" }),
        erpItemCode: "SYNTH-DRUG-A",
        role: "DISPENSE",
        quantity: "1",
        sourceUnit: "板",
        evaluatedAt,
      }),
    ).toMatchObject({ reason: "TABLE_NOT_EFFECTIVE" });
    expect(
      convertInventoryQuantityToBase({
        table: tabletTable(),
        erpItemCode: "SYNTH-DRUG-B",
        role: "DISPENSE",
        quantity: "1",
        sourceUnit: "板",
        evaluatedAt,
      }),
    ).toMatchObject({ reason: "ITEM_MISMATCH" });
  });
});

describe("FEFO batch read model", () => {
  it("allocates eligible batches by expiry and excludes unsafe batches", () => {
    const result = buildFefoBatchReadModel({
      snapshot: snapshot(),
      role: "DISPENSE",
      requestedQuantity: "1.2",
      requestedUnit: "板",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });

    expect(result.allocationStatus).toBe("PREVIEW_COMPLETE");
    expect(result.allocations).toEqual([
      expect.objectContaining({
        batchId: "batch-earliest",
        allocatedBaseQuantity: "5",
      }),
      expect.objectContaining({
        batchId: "batch-later",
        allocatedBaseQuantity: "7",
      }),
    ]);
    expect(result.excludedBatches).toEqual(
      expect.arrayContaining([
        { batchId: "batch-expired", reason: "EXPIRED" },
        { batchId: "batch-quarantined", reason: "QUARANTINED" },
        { batchId: "batch-recalled", reason: "RECALLED" },
      ]),
    );
    expect(result.readOnly).toBe(true);
  });

  it("does not allocate when the requested unit mapping is missing", () => {
    const result = buildFefoBatchReadModel({
      snapshot: snapshot(),
      role: "DISPENSE",
      requestedQuantity: "1",
      requestedUnit: "盒",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });
    expect(result.allocationStatus).toBe("UNIT_CONVERSION_NOT_ESTABLISHED");
    expect(result.allocations).toEqual([]);
    expect(result.remainingBaseQuantity).toBeNull();
  });

  it("reports insufficient eligible stock without mutating any batch", () => {
    const source = snapshot();
    const result = buildFefoBatchReadModel({
      snapshot: source,
      role: "DISPENSE",
      requestedQuantity: "3",
      requestedUnit: "板",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });
    expect(result.allocationStatus).toBe("INSUFFICIENT_ELIGIBLE_STOCK");
    expect(result.remainingBaseQuantity).toBe("5");
    expect(source.batches[0]?.availableBaseQuantity).toBe("20");
  });

  it("keeps expiry-day stock and excludes zero quantity or base-unit mismatches", () => {
    const result = buildFefoBatchReadModel({
      snapshot: snapshot({
        batches: [
          {
            batchId: "same-day",
            batchNumber: "LOT-TODAY",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-09-07",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "1",
            baseStockUnit: "片",
          },
          {
            batchId: "zero",
            batchNumber: "LOT-ZERO",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-09-08",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "0",
            baseStockUnit: "片",
          },
          {
            batchId: "wrong-unit",
            batchNumber: "LOT-WRONG-UNIT",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-09-08",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "10",
            baseStockUnit: "板",
          },
        ],
      }),
      role: "DISPENSE",
      requestedQuantity: "1",
      requestedUnit: "片",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });

    expect(result.allocationStatus).toBe("PREVIEW_COMPLETE");
    expect(result.allocations).toEqual([
      expect.objectContaining({ batchId: "same-day" }),
    ]);
    expect(result.excludedBatches).toEqual(
      expect.arrayContaining([
        { batchId: "zero", reason: "NO_AVAILABLE_QUANTITY" },
        { batchId: "wrong-unit", reason: "BASE_UNIT_MISMATCH" },
      ]),
    );
  });

  it("uses deterministic warehouse, batch-number and id tie-breakers", () => {
    const tiedBatch = (
      batchId: string,
      batchNumber: string,
      warehouseCode: string,
    ) => ({
      batchId,
      batchNumber,
      warehouseCode,
      locationCode: null,
      expiryDate: "2026-10-31",
      qualityStatus: "AVAILABLE" as const,
      availableBaseQuantity: "1",
      baseStockUnit: "片",
    });
    const result = buildFefoBatchReadModel({
      snapshot: snapshot({
        batches: [
          tiedBatch("id-b", "LOT-A", "WH-A"),
          tiedBatch("id-a", "LOT-A", "WH-A"),
          tiedBatch("id-c", "LOT-B", "WH-A"),
          tiedBatch("id-d", "LOT-A", "WH-B"),
        ],
      }),
      role: "DISPENSE",
      requestedQuantity: "4",
      requestedUnit: "片",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });

    expect(result.allocations.map((allocation) => allocation.batchId)).toEqual([
      "id-a",
      "id-b",
      "id-c",
      "id-d",
    ]);
  });

  it("rejects a stale snapshot instead of presenting old availability", () => {
    expect(() =>
      buildFefoBatchReadModel({
        snapshot: snapshot({ validUntil: "2026-09-07T13:29:59.000Z" }),
        role: "DISPENSE",
        requestedQuantity: "1",
        requestedUnit: "片",
        evaluatedAt,
        asOfDate: "2026-09-07",
      }),
    ).toThrow("INVALID_OR_STALE_ERP_INVENTORY_SNAPSHOT");
  });

  it("accepts ERPNext warehouse names that include spaces", () => {
    const result = buildFefoBatchReadModel({
      snapshot: snapshot({
        batches: [
          {
            batchId: "batch-safe",
            batchNumber: "LOT-SAFE",
            warehouseCode: "Stores - ACS",
            locationCode: null,
            expiryDate: "2026-10-31",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "10",
            baseStockUnit: "片",
          },
        ],
      }),
      role: "DISPENSE",
      requestedQuantity: "1",
      requestedUnit: "片",
      evaluatedAt,
      asOfDate: "2026-09-07",
    });
    expect(result.allocations[0]?.warehouseCode).toBe("Stores - ACS");
  });
});
