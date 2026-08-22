import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { InventoryStatusReader } from "../ports/inventory-status-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "inventory-read-1",
};
const drugId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function drugCatalogReader(): DrugCatalogReader & {
  findById: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
} {
  return {
    search: vi.fn(),
    findById: vi.fn().mockResolvedValue({ id: drugId, name: "阿莫西林胶囊" }),
  };
}

function inventoryStatusReader(): InventoryStatusReader & {
  findByDrugId: ReturnType<typeof vi.fn>;
} {
  return {
    findByDrugId: vi.fn().mockResolvedValue({
      drugId,
      status: "IN_STOCK",
      source: {
        system: "LOCAL_MVP_STATUS",
        label: "本地 MVP 库存状态快照",
      },
      sourceUpdatedAt: "2026-08-24T02:00:00.000Z",
      validUntil: "2026-08-24T06:00:00.000Z",
      evaluatedAt: "2026-08-24T03:00:00.000Z",
    }),
  };
}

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

const doctor: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

describe("inventory status API", () => {
  it("returns a scoped Lite status with the correlation identifier", async () => {
    const catalog = drugCatalogReader();
    const inventory = inventoryStatusReader();
    const app = buildApp({
      drugCatalogReader: catalog,
      inventoryStatusReader: inventory,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/inventory-status`,
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("inventory-read-1");
    expect(response.json()).toEqual({
      data: {
        inventoryStatus: {
          drugId,
          status: "IN_STOCK",
          source: {
            system: "LOCAL_MVP_STATUS",
            label: "本地 MVP 库存状态快照",
          },
          sourceUpdatedAt: "2026-08-24T02:00:00.000Z",
          validUntil: "2026-08-24T06:00:00.000Z",
          evaluatedAt: "2026-08-24T03:00:00.000Z",
        },
      },
      correlationId: "inventory-read-1",
    });
    expect(catalog.findById).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      drugId,
    );
    expect(inventory.findByDrugId).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      drugId,
    );
  });

  it("denies an untrusted target scope before reading catalog or inventory data", async () => {
    const catalog = drugCatalogReader();
    const inventory = inventoryStatusReader();
    const app = buildApp({
      drugCatalogReader: catalog,
      inventoryStatusReader: inventory,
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
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/inventory-status`,
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: "INVENTORY_STATUS_ACCESS_FORBIDDEN",
        correlationId: "inventory-read-1",
      },
    });
    expect(catalog.findById).not.toHaveBeenCalled();
    expect(inventory.findByDrugId).not.toHaveBeenCalled();
  });

  it("returns a scoped catalog not-found error without invoking inventory status", async () => {
    const catalog = drugCatalogReader();
    catalog.findById.mockResolvedValue(undefined);
    const inventory = inventoryStatusReader();
    const app = buildApp({
      drugCatalogReader: catalog,
      inventoryStatusReader: inventory,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/inventory-status`,
      headers,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: "DRUG_NOT_FOUND", correlationId: "inventory-read-1" },
    });
    expect(inventory.findByDrugId).not.toHaveBeenCalled();
  });

  it("fails closed when the inventory status reader is not configured", async () => {
    const app = buildApp({
      drugCatalogReader: drugCatalogReader(),
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}/inventory-status`,
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "INVENTORY_STATUS_UNCONFIGURED",
        correlationId: "inventory-read-1",
      },
    });
  });

  it("rejects malformed identifiers before reading catalog or inventory data", async () => {
    const catalog = drugCatalogReader();
    const inventory = inventoryStatusReader();
    const app = buildApp({
      drugCatalogReader: catalog,
      inventoryStatusReader: inventory,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/drugs/not-a-uuid/inventory-status",
      headers,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", correlationId: "inventory-read-1" },
    });
    expect(catalog.findById).not.toHaveBeenCalled();
    expect(inventory.findByDrugId).not.toHaveBeenCalled();
  });
});
