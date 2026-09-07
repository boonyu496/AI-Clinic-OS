import { describe, expect, it, vi } from "vitest";
import type { ErpBatchInventorySnapshot } from "../../domain/inventory-batch-read-model.js";
import { ErpNextInventoryReadError } from "../../ports/erpnext-inventory-reader.js";
import { ValidatedErpNextInventoryReader } from "./validated-erpnext-inventory-reader.js";

const input = {
  scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
  erpItemCode: "SYNTH-DRUG-A",
  correlationId: "inventory-read-1",
};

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
    batches: [],
    unitConversionTable: {
      version: "synthetic-uom-v1",
      erpItemCode: "SYNTH-DRUG-A",
      baseStockUnit: "片",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      expiresAt: null,
      mappings: [{ role: "DISPENSE", sourceUnit: "片", factorToBase: "1" }],
    },
    ...overrides,
  };
}

describe("ValidatedErpNextInventoryReader", () => {
  it("accepts a scoped and schema-valid ERP response", async () => {
    const transport = {
      readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
    };
    const reader = new ValidatedErpNextInventoryReader(transport);
    await expect(reader.readBatchInventory(input)).resolves.toMatchObject({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      erpItemCode: "SYNTH-DRUG-A",
    });
    expect(transport.readBatchInventory).toHaveBeenCalledWith(input);
  });

  it("rejects cross-scope, cross-item and malformed responses", async () => {
    for (const response of [
      snapshot({ tenantId: "tenant-b" }),
      snapshot({ clinicId: "clinic-b" }),
      snapshot({ erpItemCode: "SYNTH-DRUG-B" }),
      snapshot({ validUntil: "2026-09-07T13:28:00.000Z" }),
      { unexpected: true },
    ]) {
      const reader = new ValidatedErpNextInventoryReader({
        readBatchInventory: vi.fn().mockResolvedValue(response),
      });
      await expect(reader.readBatchInventory(input)).rejects.toMatchObject({
        code: "ERPNEXT_INVENTORY_INVALID_RESPONSE",
        retryable: false,
      });
    }
  });

  it("maps transport failure to a retryable unavailable error", async () => {
    const reader = new ValidatedErpNextInventoryReader({
      readBatchInventory: vi.fn().mockRejectedValue(new Error("secret")),
    });
    await expect(reader.readBatchInventory(input)).rejects.toEqual(
      new ErpNextInventoryReadError("ERPNEXT_INVENTORY_UNAVAILABLE", true),
    );
  });
});
