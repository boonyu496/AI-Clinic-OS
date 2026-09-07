import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "drug-read-1",
};
const drugId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: drugId,
    name: "阿莫西林胶囊",
    genericName: "阿莫西林",
    specification: "0.25 g × 24 粒",
    dosageForm: "胶囊剂",
    category: "抗感染药",
    baseStockUnit: "盒",
    status: "ACTIVE" as const,
    sourceSystem: "LOCAL_MVP" as const,
    createdAt: "2026-08-21T00:00:00.000Z",
    updatedAt: "2026-08-21T01:00:00.000Z",
    ...overrides,
  };
}

function reader(): DrugCatalogReader & {
  search: ReturnType<typeof vi.fn>;
  findById: ReturnType<typeof vi.fn>;
} {
  return {
    search: vi.fn().mockResolvedValue([item()]),
    findById: vi.fn().mockResolvedValue(item()),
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

describe("drug catalog API", () => {
  it("returns scoped doctor search results with the correlation identifier", async () => {
    const drugCatalogReader = reader();
    const app = buildApp({ drugCatalogReader, principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/drugs?q=%E9%98%BF%E8%8E%AB%E8%A5%BF%E6%9E%97",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("drug-read-1");
    expect(response.json()).toMatchObject({
      data: { drugs: [{ name: "阿莫西林胶囊", sourceSystem: "LOCAL_MVP" }] },
      correlationId: "drug-read-1",
    });
    expect(drugCatalogReader.search).toHaveBeenCalledWith({
      scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
      query: "阿莫西林",
    });
  });

  it("returns an optional clinical dose profile without treating it as a prescription", async () => {
    const drugCatalogReader = reader();
    drugCatalogReader.findById.mockResolvedValue(
      item({
        doseProfile: {
          strengthAmount: "250",
          strengthUnit: "mg",
          dispensingUnit: "capsule",
        },
      }),
    );
    const app = buildApp({ drugCatalogReader, principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}`,
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        drug: {
          id: drugId,
          doseProfile: {
            strengthAmount: "250",
            strengthUnit: "mg",
            dispensingUnit: "capsule",
          },
        },
      },
    });
  });

  it("returns a scoped single catalog item without exposing tenant or clinic fields", async () => {
    const drugCatalogReader = reader();
    const app = buildApp({ drugCatalogReader, principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}`,
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        drug: {
          id: drugId,
          name: "阿莫西林胶囊",
          specification: "0.25 g × 24 粒",
          dosageForm: "胶囊剂",
          status: "ACTIVE",
          sourceSystem: "LOCAL_MVP",
          updatedAt: "2026-08-21T01:00:00.000Z",
        },
      },
      correlationId: "drug-read-1",
    });
    expect(drugCatalogReader.findById).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      drugId,
    );
  });

  it("returns a stable not-found error when the item is absent from the requested scope", async () => {
    const drugCatalogReader = reader();
    drugCatalogReader.findById.mockResolvedValue(undefined);
    const app = buildApp({ drugCatalogReader, principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${drugId}`,
      headers,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        code: "DRUG_NOT_FOUND",
        message: "当前诊所未找到该药品。",
        correlationId: "drug-read-1",
        retryable: false,
      },
    });
  });

  it("denies a browser-requested scope outside the trusted doctor membership before reading", async () => {
    const drugCatalogReader = reader();
    const app = buildApp({
      drugCatalogReader,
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
      url: "/v1/drugs",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: "DRUG_CATALOG_ACCESS_FORBIDDEN",
        correlationId: "drug-read-1",
      },
    });
    expect(drugCatalogReader.search).not.toHaveBeenCalled();
  });

  it("fails closed when the catalog reader is not configured", async () => {
    const app = buildApp({ principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/drugs",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "DRUG_CATALOG_UNCONFIGURED",
        correlationId: "drug-read-1",
      },
    });
  });

  it("rejects malformed catalog identifiers before invoking the reader", async () => {
    const drugCatalogReader = reader();
    const app = buildApp({ drugCatalogReader, principalResolver: doctor });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/drugs/not-a-uuid",
      headers,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", correlationId: "drug-read-1" },
    });
    expect(drugCatalogReader.findById).not.toHaveBeenCalled();
  });
});
