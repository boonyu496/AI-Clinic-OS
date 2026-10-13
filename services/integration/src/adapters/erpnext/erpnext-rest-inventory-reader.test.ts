import { describe, expect, it, vi } from "vitest";
import type { ErpBatchInventorySnapshot } from "../../domain/inventory-batch-read-model.js";
import { ErpNextInventoryReadError } from "../../ports/erpnext-inventory-reader.js";
import { ValidatedErpNextInventoryReader } from "./validated-erpnext-inventory-reader.js";
import {
  ErpNextRestInventoryReader,
  erpNextBatchReadVersion,
  erpQuantityToDecimalString,
} from "./erpnext-rest-inventory-reader.js";

const mapping: ClinicErpMapping = {
  tenantId: "tenant-lab",
  clinicId: "clinic-lab",
  company: "AI Clinic Synthetic",
  warehouseCode: "Stores - ACS",
  customerCode: "ACI0147-SYNTH-CUSTOMER",
  timezone: "Asia/Shanghai",
  mappingVersion: "aci0165-clinic-erp-mapping-v1",
};

const input = {
  scope: { tenantId: "tenant-lab", clinicId: "clinic-lab" },
  erpItemCode: "ACI0146-SYNTH-DRUG",
  correlationId: "inventory-read-1",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function itemBody(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    data: {
      item_code: "ACI0146-SYNTH-DRUG",
      stock_uom: "Nos",
      creation: "2026-09-01 00:00:00",
      uoms: [],
      ...overrides,
    },
  };
}

function reader(fetchImpl: typeof fetch) {
  return new ErpNextRestInventoryReader({
    baseUrl: "http://127.0.0.1:8104",
    siteHost: "lab.localhost",
    apiKey: "synthetic-key",
    apiSecret: "synthetic-secret",
    mapping,
    fetchImpl,
    now: () => new Date("2026-09-10T15:00:00.000Z"),
  });
}

describe("erpQuantityToDecimalString", () => {
  it("accepts exact decimal strings and safe integers", () => {
    expect(erpQuantityToDecimalString("30")).toBe("30");
    expect(erpQuantityToDecimalString(30)).toBe("30");
    expect(erpQuantityToDecimalString("1.5")).toBe("1.5");
  });

  it("rejects inexact floating point values", () => {
    expect(erpQuantityToDecimalString(0.1 + 0.2)).toBeUndefined();
    expect(erpQuantityToDecimalString(-1)).toBeUndefined();
  });
});

describe("ErpNextRestInventoryReader", () => {
  async function unitSnapshot(
    uoms: unknown[],
    stock_uom = "Nos",
    scopedMapping = mapping,
  ) {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, itemBody({ stock_uom, uoms })))
      .mockResolvedValueOnce(jsonResponse(200, { data: [] }))
      .mockResolvedValueOnce(jsonResponse(200, { message: [] }));
    const transport = new ErpNextRestInventoryReader({
      baseUrl: "http://127.0.0.1:8104",
      siteHost: "lab.localhost",
      apiKey: "synthetic-key",
      apiSecret: "synthetic-secret",
      mapping: scopedMapping,
      fetchImpl,
      now: () => new Date("2026-09-10T15:00:00Z"),
    });
    return (await transport.readBatchInventory({
      ...input,
      scope: {
        tenantId: scopedMapping.tenantId,
        clinicId: scopedMapping.clinicId,
      },
    })) as ErpBatchInventorySnapshot;
  }
  it("keeps content version stable across ERP row order, equal decimal spellings and identical duplicates", async () => {
    const a = await unitSnapshot([
      { uom: "tablet", conversion_factor: "1.00" },
      { uom: "Box", conversion_factor: "24" },
    ]);
    const b = await unitSnapshot([
      { uom: "Box", conversion_factor: "24.0" },
      { uom: "tablet", conversion_factor: "1" },
      { uom: "tablet", conversion_factor: "1.0" },
    ]);
    expect(a.unitConversionTable).toEqual(b.unitConversionTable);
    expect(a.unitConversionTable.version.length).toBeLessThanOrEqual(64);
  });
  it("changes content versions across clinic or base-stock units", async () => {
    const a = await unitSnapshot([]);
    const b = await unitSnapshot([], "Nos", {
      ...mapping,
      clinicId: "other-clinic",
    });
    const c = await unitSnapshot([], "片");
    expect(a.unitConversionTable.version).not.toBe(
      b.unitConversionTable.version,
    );
    expect(a.unitConversionTable.version).not.toBe(
      c.unitConversionTable.version,
    );
  });
  it.each([
    [
      { uom: "tablet", conversion_factor: "1" },
      { uom: "tablet", conversion_factor: "2" },
    ],
    [{ uom: "Nos", conversion_factor: "2" }],
    [{ uom: "tablet", conversion_factor: "0" }],
  ])(
    "rejects conflicting, non-identity base or invalid ERP conversion rows",
    async (rows) => {
      await expect(unitSnapshot(rows)).rejects.toEqual(
        new ErpNextInventoryReadError(
          "ERPNEXT_INVENTORY_INVALID_RESPONSE",
          false,
        ),
      );
    },
  );
  it("changes the unit version when an ERP conversion factor changes", async () => {
    async function version(factor: string) {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          jsonResponse(
            200,
            itemBody({ uoms: [{ uom: "tablet", conversion_factor: factor }] }),
          ),
        )
        .mockResolvedValueOnce(jsonResponse(200, { data: [] }))
        .mockResolvedValueOnce(jsonResponse(200, { message: [] }));
      const snapshot = (await reader(fetchImpl).readBatchInventory(
        input,
      )) as ErpBatchInventorySnapshot;
      return snapshot.unitConversionTable.version;
    }
    expect(await version("1")).not.toBe(await version("2"));
  });
  it("reads scoped batch qty, expiry and Item UOM without inventing recall", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, itemBody()))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: [
            {
              name: "ACI0146-SYNTH-BATCH",
              batch_id: "ACI0146-SYNTH-BATCH",
              item: "ACI0146-SYNTH-DRUG",
              expiry_date: "2027-12-31",
              disabled: 0,
            },
            {
              name: "ACI0146-Q",
              batch_id: "ACI0146-Q",
              item: "ACI0146-SYNTH-DRUG",
              expiry_date: "2027-06-01",
              disabled: 1,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          message: [
            {
              batch_no: "ACI0146-SYNTH-BATCH",
              warehouse: "Stores - ACS",
              qty: 30,
            },
            { batch_no: "ACI0146-Q", warehouse: "Stores - ACS", qty: 4 },
            { batch_no: "OTHER-WH", warehouse: "Stores - OTHER", qty: 99 },
          ],
        }),
      );

    const snapshot = (await reader(fetchImpl).readBatchInventory(
      input,
    )) as ErpBatchInventorySnapshot;
    expect(snapshot).toMatchObject({
      tenantId: "tenant-lab",
      clinicId: "clinic-lab",
      erpItemCode: "ACI0146-SYNTH-DRUG",
      sourceVersion: erpNextBatchReadVersion,
      sourceUpdatedAt: "2026-09-10T15:00:00.000Z",
      validUntil: "2026-09-10T15:05:00.000Z",
      unitConversionTable: {
        version: expect.stringMatching(/^erp-item-uom-v2-[A-Za-z0-9_-]{43}$/),
        baseStockUnit: "Nos",
        mappings: expect.arrayContaining([
          { role: "PURCHASE", sourceUnit: "Nos", factorToBase: "1" },
          { role: "DISPENSE", sourceUnit: "Nos", factorToBase: "1" },
        ]),
      },
    });
    expect(snapshot.batches).toEqual([
      {
        batchId: "ACI0146-SYNTH-BATCH",
        batchNumber: "ACI0146-SYNTH-BATCH",
        warehouseCode: "Stores - ACS",
        locationCode: null,
        expiryDate: "2027-12-31",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "30",
        baseStockUnit: "Nos",
      },
      {
        batchId: "ACI0146-Q",
        batchNumber: "ACI0146-Q",
        warehouseCode: "Stores - ACS",
        locationCode: null,
        expiryDate: "2027-06-01",
        qualityStatus: "QUARANTINED",
        availableBaseQuantity: "4",
        baseStockUnit: "Nos",
      },
    ]);
    expect(JSON.stringify(snapshot)).not.toMatch(/RECALLED|secret/);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      "/api/resource/Item/",
    );
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain("get_batch_qty");

    const validated = new ValidatedErpNextInventoryReader({
      readBatchInventory: async () => snapshot,
    });
    await expect(validated.readBatchInventory(input)).resolves.toMatchObject({
      tenantId: "tenant-lab",
      erpItemCode: "ACI0146-SYNTH-DRUG",
    });
  });

  it("does not call ERP when the request scope misses the clinic mapping", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(
      reader(fetchImpl).readBatchInventory({
        ...input,
        scope: { tenantId: "tenant-other", clinicId: "clinic-lab" },
      }),
    ).rejects.toEqual(
      new ErpNextInventoryReadError(
        "ERPNEXT_INVENTORY_INVALID_RESPONSE",
        false,
      ),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fails closed on missing expiry or inexact quantity", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, itemBody()))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: [
            {
              name: "ACI0146-SYNTH-BATCH",
              batch_id: "ACI0146-SYNTH-BATCH",
              item: "ACI0146-SYNTH-DRUG",
              expiry_date: "",
              disabled: 0,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          message: [
            {
              batch_no: "ACI0146-SYNTH-BATCH",
              warehouse: "Stores - ACS",
              qty: 30,
            },
          ],
        }),
      );
    await expect(reader(fetchImpl).readBatchInventory(input)).rejects.toEqual(
      new ErpNextInventoryReadError(
        "ERPNEXT_INVENTORY_INVALID_RESPONSE",
        false,
      ),
    );
  });

  it("maps transport failure to a retryable unavailable error without leaking secrets", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("secret"));
    await expect(reader(fetchImpl).readBatchInventory(input)).rejects.toEqual(
      new ErpNextInventoryReadError("ERPNEXT_INVENTORY_UNAVAILABLE", true),
    );
  });
});
