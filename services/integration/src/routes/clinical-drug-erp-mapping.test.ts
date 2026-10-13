import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FailingClinicalDrugErpMappingRepository,
  InMemoryClinicalDrugErpMappingRepository,
  seededSynthDrugErpMapping,
} from "../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js";
import { buildApp } from "../app.js";
import { clinicalDrugErpMappingUiCopy } from "../domain/clinical-drug-erp-mapping.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { ErpBatchInventorySnapshot } from "../domain/inventory-batch-read-model.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "mapping-1",
};
const catalogItemId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";
const confirmBody = {
  catalogItemId,
  erpItemCode: "ACI0146-SYNTH-DRUG",
  specification: "0.25 g × 24 粒",
  baseStockUnit: "片",
  dispensingUnit: "tablet" as const,
  unitConversionVersion: "synthetic-uom-v1",
  humanConfirmedUniqueMapping: true as const,
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  extras: Partial<AuthenticatedPrincipal> = {},
): PrincipalResolver {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    resolve: vi.fn().mockResolvedValue({
      id: `${role.toLowerCase()}-1`,
      roleAssignments: [{ role, ...scope, active: true }],
      clinicMemberships: [{ ...scope, active: true }],
      clinicalQualifications:
        role === "DOCTOR"
          ? [{ type: "PHYSICIAN", ...scope, active: true }]
          : [],
      ...extras,
    }),
  };
}

function catalogReader(): DrugCatalogReader {
  return {
    search: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({
      id: catalogItemId,
      name: "阿莫西林胶囊",
      baseStockUnit: "片",
      doseProfile: {
        strengthAmount: "1",
        strengthUnit: "mg",
        dispensingUnit: "tablet",
      },
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: "2026-08-21T00:00:00.000Z",
      updatedAt: "2026-08-21T01:00:00.000Z",
    }),
  };
}

function unitReader(overrides: Partial<ErpBatchInventorySnapshot> = {}) {
  return {
    readBatchInventory: vi.fn().mockResolvedValue({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      erpItemCode: confirmBody.erpItemCode,
      sourceSystem: "ERPNEXT_MARLEY",
      sourceVersion: "synthetic-erp-v1",
      sourceUpdatedAt: "2026-10-13T00:00:00Z",
      validUntil: "2026-10-13T00:05:00Z",
      batches: [],
      unitConversionTable: {
        version: confirmBody.unitConversionVersion,
        erpItemCode: confirmBody.erpItemCode,
        baseStockUnit: "片",
        effectiveFrom: "2026-01-01T00:00:00Z",
        expiresAt: null,
        mappings: [{ role: "DISPENSE", sourceUnit: "片", factorToBase: "1" }],
      },
      ...overrides,
    }),
  };
}
const unitNow = () => new Date("2026-10-13T00:01:00Z");

describe("clinical drug ERP mapping API", () => {
  it("re-reads unit evidence at confirmation and rejects drift after a preview", async () => {
    const first = await unitReader().readBatchInventory();
    const changed = {
      ...first,
      unitConversionTable: {
        ...first.unitConversionTable,
        version: "changed-unit-version",
      },
    };
    const reader = {
      readBatchInventory: vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(changed),
    };
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
      erpNextInventoryReader: reader,
      now: unitNow,
    });
    apps.push(app);
    const preview = await app.inject({
      method: "GET",
      url: `/v1/clinic-admin/drug-erp-mappings/unit-basis?catalogItemId=${catalogItemId}&erpItemCode=${confirmBody.erpItemCode}`,
      headers,
    });
    expect(preview.statusCode).toBe(200);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(response.statusCode).toBe(409);
    expect(repository.records).toHaveLength(0);
    expect(reader.readBatchInventory).toHaveBeenCalledTimes(2);
  });
  it("rejects mapping confirmation without a configured trusted ERP unit reader", async () => {
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
    });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(response.statusCode).toBe(503);
    expect(repository.records).toHaveLength(0);
  });
  it("lets a doctor read a unique mapping and keeps ERP item read-only", async () => {
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: `/v1/drugs/${catalogItemId}/erp-item-mapping`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        outcome: "UNIQUE",
        mapping: {
          erpItemCode: "SYNTH-DRUG-A",
          mappingVersion: 1,
          specification: "0.25 g × 24 粒",
        },
        message: clinicalDrugErpMappingUiCopy.unique,
      },
    });
  });

  it("returns NOT_MAPPED for another clinic's mapping and does not guess from names", async () => {
    const repository = seededSynthDrugErpMapping();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      clinicalDrugErpMappingRepository: repository,
    });
    apps.push(app);
    const otherClinic = await app.inject({
      method: "GET",
      url: `/v1/drugs/${catalogItemId}/erp-item-mapping`,
      headers: { ...headers, "x-clinic-id": "clinic-b" },
    });
    expect(otherClinic.statusCode).toBe(403);

    const empty = buildApp({
      principalResolver: principal("DOCTOR"),
      clinicalDrugErpMappingRepository:
        new InMemoryClinicalDrugErpMappingRepository(),
    });
    apps.push(empty);
    const unmapped = await empty.inject({
      method: "GET",
      url: `/v1/drugs/${catalogItemId}/erp-item-mapping`,
      headers,
    });
    expect(unmapped.statusCode).toBe(200);
    expect(unmapped.json()).toMatchObject({
      data: { outcome: "NOT_MAPPED", mapping: null },
    });
  });

  it("lets a nurse read mapping and denies doctor writes", async () => {
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const nurseApp = buildApp({
      principalResolver: principal("NURSE"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(nurseApp);
    const read = await nurseApp.inject({
      method: "GET",
      url: `/v1/drugs/${catalogItemId}/erp-item-mapping`,
      headers,
    });
    expect(read.statusCode).toBe(200);

    const doctorApp = buildApp({
      principalResolver: principal("DOCTOR"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
    });
    apps.push(doctorApp);
    const denied = await doctorApp.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(denied.statusCode).toBe(403);
    expect(repository.records).toHaveLength(0);
  });

  it("lets clinic admin confirm a unique mapping with an explicit human flag and audits the write", async () => {
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
      erpNextInventoryReader: unitReader(),
      now: unitNow,
    });
    apps.push(app);
    const confirmed = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json()).toMatchObject({
      data: {
        mapping: {
          erpItemCode: "ACI0146-SYNTH-DRUG",
          mappingVersion: 1,
          status: "ACTIVE",
        },
      },
    });
    expect(
      repository.audit.some(
        (entry) =>
          entry.action === "CLINICAL_DRUG_ERP_MAPPING_WRITE" &&
          entry.outcome === "SUCCEEDED",
      ),
    ).toBe(true);

    const named = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: { ...confirmBody, chineseName: "阿莫西林" },
    });
    expect(named.statusCode).toBe(400);
  });

  it("fails closed when mapping audit cannot be written", async () => {
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository:
        new FailingClinicalDrugErpMappingRepository(),
      erpNextInventoryReader: unitReader(),
      now: unitNow,
    });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DRUG_ERP_MAPPING_AUDIT_FAILED" },
    });
  });

  it("previews current unit evidence without confirming or exposing inventory rows", async () => {
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const reader = unitReader();
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
      erpNextInventoryReader: reader,
      now: unitNow,
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: `/v1/clinic-admin/drug-erp-mappings/unit-basis?catalogItemId=${catalogItemId}&erpItemCode=${confirmBody.erpItemCode}`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      unitConversionVersion: confirmBody.unitConversionVersion,
      baseStockUnit: "片",
      dispensingUnit: "tablet",
      sourceUnit: "片",
      confirmationRequired: true,
    });
    expect(response.json().data.batches).toBeUndefined();
    expect(repository.records).toHaveLength(0);
    expect(repository.audit).toHaveLength(0);
    expect(reader.readBatchInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        correlationId: "mapping-1",
      }),
    );
  });

  it.each([
    ["unitConversionVersion", "invented-version"],
    ["baseStockUnit", "盒"],
    ["dispensingUnit", "capsule"],
  ])(
    "rejects a submitted %s that disagrees with the current unit basis",
    async (field, value) => {
      const repository = new InMemoryClinicalDrugErpMappingRepository();
      const app = buildApp({
        principalResolver: principal("CLINIC_ADMIN"),
        drugCatalogReader: catalogReader(),
        clinicalDrugErpMappingRepository: repository,
        erpNextInventoryReader: unitReader(),
        now: unitNow,
      });
      apps.push(app);
      const response = await app.inject({
        method: "PUT",
        url: "/v1/clinic-admin/drug-erp-mappings",
        headers,
        payload: { ...confirmBody, [field]: value },
      });
      expect(response.statusCode).toBe(409);
      expect(repository.records).toHaveLength(0);
      expect(repository.audit).toHaveLength(0);
    },
  );

  it.each([
    { tenantId: "tenant-other" },
    { clinicId: "clinic-other" },
    { erpItemCode: "OTHER" },
    { validUntil: "2026-10-13T00:01:00Z" },
  ])(
    "rejects foreign or stale ERP unit snapshots before persistence",
    async (overrides) => {
      const repository = new InMemoryClinicalDrugErpMappingRepository();
      const app = buildApp({
        principalResolver: principal("CLINIC_ADMIN"),
        drugCatalogReader: catalogReader(),
        clinicalDrugErpMappingRepository: repository,
        erpNextInventoryReader: unitReader(overrides),
        now: unitNow,
      });
      apps.push(app);
      const response = await app.inject({
        method: "PUT",
        url: "/v1/clinic-admin/drug-erp-mappings",
        headers,
        payload: confirmBody,
      });
      expect(response.statusCode).toBe(409);
      expect(repository.records).toHaveLength(0);
    },
  );

  it("denies a doctor and foreign clinic before unit-basis reads", async () => {
    const reader = unitReader();
    const app = buildApp({
      principalResolver: principal("DOCTOR"),
      erpNextInventoryReader: reader,
      drugCatalogReader: catalogReader(),
    });
    apps.push(app);
    for (const extra of [{}, { "x-clinic-id": "clinic-other" }]) {
      const response = await app.inject({
        method: "GET",
        url: `/v1/clinic-admin/drug-erp-mappings/unit-basis?catalogItemId=${catalogItemId}&erpItemCode=${confirmBody.erpItemCode}`,
        headers: { ...headers, ...extra },
      });
      expect(response.statusCode).toBe(403);
    }
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("maps ERP failures without saving or leaking dependency messages", async () => {
    const repository = new InMemoryClinicalDrugErpMappingRepository();
    const reader = {
      readBatchInventory: vi
        .fn()
        .mockRejectedValue(new Error("private-secret")),
    };
    const app = buildApp({
      principalResolver: principal("CLINIC_ADMIN"),
      drugCatalogReader: catalogReader(),
      clinicalDrugErpMappingRepository: repository,
      erpNextInventoryReader: reader,
      now: unitNow,
    });
    apps.push(app);
    const response = await app.inject({
      method: "PUT",
      url: "/v1/clinic-admin/drug-erp-mappings",
      headers,
      payload: confirmBody,
    });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain("private-secret");
    expect(repository.records).toHaveLength(0);
  });
});
