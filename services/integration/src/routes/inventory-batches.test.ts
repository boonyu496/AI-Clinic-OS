import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ErpBatchInventorySnapshot } from "../domain/inventory-batch-read-model.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "inventory-fefo-1",
};
const now = () => new Date("2026-09-06T16:30:00.000Z");

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

const principalResolver: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

function clinicProfile(timezone: string | null = "Asia/Shanghai") {
  const port: ClinicProfileReadPort & { read: ReturnType<typeof vi.fn> } = {
    read: vi.fn().mockResolvedValue({
      state: "configured",
      profile: {
        displayName: "合成诊所",
        ...(timezone ? { timezone } : {}),
      },
    }),
  };
  return port;
}

function snapshot(): ErpBatchInventorySnapshot {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    erpItemCode: "SYNTH-DRUG-A",
    sourceSystem: "ERPNEXT_MARLEY",
    sourceVersion: "erp-synthetic-v1",
    sourceUpdatedAt: "2026-09-06T16:29:00.000Z",
    validUntil: "2026-09-06T16:35:00.000Z",
    unitConversionTable: {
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
    },
    batches: [
      {
        batchId: "batch-safe",
        batchNumber: "LOT-SAFE",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-07",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "20",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-expired-local-date",
        batchNumber: "LOT-OLD",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-06",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "20",
        baseStockUnit: "片",
      },
    ],
  };
}

function inventoryReader(
  result: ErpBatchInventorySnapshot = snapshot(),
): ErpNextInventoryReader & { readBatchInventory: ReturnType<typeof vi.fn> } {
  return { readBatchInventory: vi.fn().mockResolvedValue(result) };
}

describe("ERP batch inventory FEFO preview API", () => {
  it("uses clinic local date and returns a read-only item-scoped preview", async () => {
    const reader = inventoryReader();
    const profile = clinicProfile();
    const app = buildApp({
      erpNextInventoryReader: reader,
      clinicProfileReadPort: profile,
      principalResolver,
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=1&requestedUnit=%E6%9D%BF&unitRole=DISPENSE",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("inventory-fefo-1");
    expect(response.json()).toMatchObject({
      data: {
        readModel: {
          asOfDate: "2026-09-07",
          allocationStatus: "PREVIEW_COMPLETE",
          readOnly: true,
          conversion: { baseQuantity: "10", baseStockUnit: "片" },
          allocations: [{ batchId: "batch-safe" }],
          excludedBatches: [
            { batchId: "batch-expired-local-date", reason: "EXPIRED" },
          ],
        },
      },
      correlationId: "inventory-fefo-1",
    });
    expect(reader.readBatchInventory).toHaveBeenCalledWith({
      scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
      erpItemCode: "SYNTH-DRUG-A",
      correlationId: "inventory-fefo-1",
    });
  });

  it("denies a cross-tenant principal before reading clinic or ERP data", async () => {
    const reader = inventoryReader();
    const profile = clinicProfile();
    const app = buildApp({
      erpNextInventoryReader: reader,
      clinicProfileReadPort: profile,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            roleAssignments: [
              {
                role: "DOCTOR",
                tenantId: "tenant-b",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicMemberships: [
              { tenantId: "tenant-b", clinicId: "clinic-a", active: true },
            ],
          }),
        ),
      },
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=1&requestedUnit=%E7%89%87",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "INVENTORY_BATCH_ACCESS_FORBIDDEN" },
    });
    expect(profile.read).not.toHaveBeenCalled();
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("fails closed when clinic timezone is not established", async () => {
    const reader = inventoryReader();
    const app = buildApp({
      erpNextInventoryReader: reader,
      clinicProfileReadPort: clinicProfile(null),
      principalResolver,
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=1&requestedUnit=%E7%89%87",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED" },
    });
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("maps provider failures without exposing the underlying error", async () => {
    const reader: ErpNextInventoryReader = {
      readBatchInventory: vi
        .fn()
        .mockRejectedValue(
          new ErpNextInventoryReadError("ERPNEXT_INVENTORY_UNAVAILABLE", true),
        ),
    };
    const app = buildApp({
      erpNextInventoryReader: reader,
      clinicProfileReadPort: clinicProfile(),
      principalResolver,
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=1&requestedUnit=%E7%89%87",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "ERPNEXT_INVENTORY_UNAVAILABLE",
        retryable: true,
        correlationId: "inventory-fefo-1",
      },
    });
    expect(response.body).not.toContain("secret");
  });

  it("returns an explicit no-conversion outcome without allocating batches", async () => {
    const app = buildApp({
      erpNextInventoryReader: inventoryReader(),
      clinicProfileReadPort: clinicProfile(),
      principalResolver,
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=1&requestedUnit=%E7%93%B6",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        readModel: {
          allocationStatus: "UNIT_CONVERSION_NOT_ESTABLISHED",
          allocations: [],
          remainingBaseQuantity: null,
        },
      },
    });
  });

  it("rejects a non-canonical quantity before reading ERP data", async () => {
    const reader = inventoryReader();
    const app = buildApp({
      erpNextInventoryReader: reader,
      clinicProfileReadPort: clinicProfile(),
      principalResolver,
      inventoryBatchNow: now,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/inventory/erp-items/SYNTH-DRUG-A/fefo-preview?requestedQuantity=0001&requestedUnit=%E7%89%87",
      headers,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });
});
