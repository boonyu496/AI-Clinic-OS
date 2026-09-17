import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryDiagnosisCodeCatalogRepository } from "../adapters/construction/in-memory-diagnosis-code-catalog-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "dx-catalog-1",
};

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

function resolverFor(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("diagnosis code catalog search", () => {
  it("returns ranked active catalog hits for a physician", async () => {
    const catalog = new InMemoryDiagnosisCodeCatalogRepository();
    catalog.seedActive([
      { code: "I25.103", display: "冠状动脉粥样硬化性心脏病" },
      { code: "I11.900", display: "高血压性心脏病" },
      { code: "M10.900", display: "痛风" },
    ]);
    const app = buildApp({
      diagnosisCodeCatalogRepository: catalog,
      principalResolver: resolverFor(doctorPrincipal()),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-codes?q=" + encodeURIComponent("心脏病"),
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.catalog.availability).toBe("READY");
    expect(
      response.json().data.catalog.items.map((item: { code: string }) => item.code),
    ).toEqual(["I11.900", "I25.103"]);
  });

  it("does not invent codes when no active release exists", async () => {
    const app = buildApp({
      diagnosisCodeCatalogRepository:
        new InMemoryDiagnosisCodeCatalogRepository(),
      principalResolver: resolverFor(doctorPrincipal()),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-codes?q=J06.9",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.catalog).toMatchObject({
      availability: "NOT_CONFIGURED",
      items: [],
    });
  });

  it("rejects a nurse searching the diagnosis catalog", async () => {
    const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
    const app = buildApp({
      diagnosisCodeCatalogRepository:
        new InMemoryDiagnosisCodeCatalogRepository(),
      principalResolver: resolverFor({
        id: "nurse-1",
        roleAssignments: [{ role: "NURSE", ...scope, active: true }],
        clinicMemberships: [{ ...scope, active: true }],
        clinicalQualifications: [
          { type: "REGISTERED_NURSE", ...scope, active: true },
        ],
      }),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-codes?q=痛风",
      headers,
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects empty queries instead of dumping the catalog", async () => {
    const app = buildApp({
      diagnosisCodeCatalogRepository:
        new InMemoryDiagnosisCodeCatalogRepository(),
      principalResolver: resolverFor(doctorPrincipal()),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-codes",
      headers,
    });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
  });
});
