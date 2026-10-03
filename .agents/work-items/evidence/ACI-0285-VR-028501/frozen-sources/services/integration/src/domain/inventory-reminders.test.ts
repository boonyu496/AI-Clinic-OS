import { describe, expect, it } from "vitest";
import type { InventoryBatchRecord } from "./inventory-batch-read-model.js";
import {
  assembleInventoryReminders,
  inventoryReminderAsOfDate,
  inventoryReminderContractVersion,
  parseInventoryReminderItemCodes,
} from "./inventory-reminders.js";

function batch(
  overrides: Partial<InventoryBatchRecord> = {},
): InventoryBatchRecord {
  return {
    batchId: "batch-near",
    batchNumber: "LOT-NEAR",
    warehouseCode: "WH-A",
    locationCode: null,
    expiryDate: "2026-09-20",
    qualityStatus: "AVAILABLE",
    availableBaseQuantity: "12",
    baseStockUnit: "片",
    ...overrides,
  };
}

describe("inventory reminder projection", () => {
  it("classifies near-expiry, expired-available and quarantined batches without quantities", () => {
    const board = assembleInventoryReminders({
      asOfDate: "2026-09-08",
      catalogStatus: "CONFIGURED",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      snapshots: [
        {
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          erpItemCode: "SYNTH-DRUG-A",
          batches: [
            batch(),
            batch({
              batchId: "batch-expired",
              batchNumber: "LOT-OLD",
              expiryDate: "2026-09-07",
            }),
            batch({
              batchId: "batch-quarantined",
              batchNumber: "LOT-Q",
              qualityStatus: "QUARANTINED",
              expiryDate: "2026-09-01",
            }),
            batch({
              batchId: "batch-recalled",
              qualityStatus: "RECALLED",
            }),
            batch({
              batchId: "batch-zero",
              availableBaseQuantity: "0",
            }),
            batch({
              batchId: "batch-far",
              expiryDate: "2027-01-01",
            }),
          ],
        },
        {
          tenantId: "tenant-b",
          clinicId: "clinic-a",
          erpItemCode: "OTHER-CLINIC",
          batches: [batch({ batchId: "batch-other-tenant" })],
        },
      ],
    });

    expect(board.contractVersion).toBe(inventoryReminderContractVersion);
    expect(board.sourceOfTruth).toBe("ERPNEXT_MARLEY");
    expect(board.informationalOnly).toBe(true);
    expect(board.nearExpiryWindowDays).toBe(30);
    expect(board.counts).toEqual({
      nearExpiry: 1,
      expiredAvailable: 1,
      quarantined: 1,
    });
    expect(board.reminders.map((item) => item.kind)).toEqual([
      "NEAR_EXPIRY",
      "EXPIRED_AVAILABLE",
      "QUARANTINED",
    ]);
    expect(JSON.stringify(board)).not.toMatch(
      /availableBaseQuantity|"12"|片|locationCode/,
    );
  });

  it("returns an empty configured-empty catalog without inventing a warehouse dump", () => {
    const board = assembleInventoryReminders({
      asOfDate: "2026-09-08",
      catalogStatus: "UNCONFIGURED_ITEM_LIST",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      snapshots: [],
    });
    expect(board.catalogStatus).toBe("UNCONFIGURED_ITEM_LIST");
    expect(board.reminders).toEqual([]);
  });

  it("parses a bounded unique item-code list and uses the clinic timezone date", () => {
    expect(
      parseInventoryReminderItemCodes(" SYNTH-A, SYNTH-B, SYNTH-A "),
    ).toEqual(["SYNTH-A", "SYNTH-B"]);
    expect(parseInventoryReminderItemCodes("")).toEqual([]);
    expect(() =>
      parseInventoryReminderItemCodes(
        Array.from({ length: 33 }, (_, i) => `I${i}`).join(","),
      ),
    ).toThrow(/最多 32/);
    expect(
      inventoryReminderAsOfDate(new Date("2026-09-07T16:30:00.000Z")),
    ).toBe("2026-09-08");
  });
});
