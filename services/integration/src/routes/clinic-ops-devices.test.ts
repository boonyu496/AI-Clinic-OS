import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FailingClinicOpsAuditRepository,
  InMemoryClinicOpsAuditRepository,
} from "../adapters/clinic-ops/in-memory-clinic-ops-audit-repository.js";
import { InMemoryClinicOpsDeviceProvider } from "../adapters/clinic-ops/in-memory-clinic-ops-device-provider.js";
import { UnconfiguredClinicOpsDeviceProvider } from "../adapters/construction/unconfigured-clinic-ops-device-provider.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DrugCatalogItem } from "../domain/drug-catalog.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "clinic-ops-1",
};
const writeHeaders = { ...headers, "idempotency-key": "ops-key-123" };

const licensedMappings = [
  { deviceRole: "PRESCRIPTION_PRINTER" as const, channel: "BROWSER_OS_PRINT" },
  { deviceRole: "RECEIPT_PRINTER" as const, channel: "BROWSER_OS_PRINT" },
  { deviceRole: "LABEL_PRINTER" as const, channel: "BROWSER_OS_PRINT" },
  { deviceRole: "BARCODE_SCANNER" as const, channel: "HID_KEYBOARD_WEDGE" },
];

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

function nursePrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "nurse-1",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function adminPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "admin-1",
    roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function aiPrincipal(): AuthenticatedPrincipal {
  return {
    id: "ai-1",
    roleAssignments: [],
    clinicMemberships: [],
    clinicalQualifications: [],
  };
}

function catalogItem(): DrugCatalogItem {
  return {
    id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    name: "阿莫西林胶囊",
    genericName: "amox-500",
    baseStockUnit: "盒",
    status: "ACTIVE",
    sourceSystem: "LOCAL_MVP",
    createdAt: "2026-08-21T00:00:00.000Z",
    updatedAt: "2026-08-21T01:00:00.000Z",
  };
}

function catalogReader(): DrugCatalogReader {
  return {
    search: vi.fn(async ({ query }) =>
      query && catalogItem().genericName === query ? [catalogItem()] : [],
    ),
    findById: vi.fn(async () => catalogItem()),
  };
}

function resolverOf(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function memoryApp(
  principal: AuthenticatedPrincipal = doctorPrincipal(),
  audit:
    | InMemoryClinicOpsAuditRepository
    | FailingClinicOpsAuditRepository = new InMemoryClinicOpsAuditRepository(),
) {
  const provider = new InMemoryClinicOpsDeviceProvider(catalogReader());
  const app = buildApp({
    clinicOpsDeviceProvider: provider,
    clinicOpsAuditRepository: audit,
    principalResolver: resolverOf(principal),
    drugCatalogReader: catalogReader(),
  });
  apps.push(app);
  return { app, provider, audit };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("clinic ops device map, print retry and barcode scan", () => {
  it("returns unconfigured without inventing device facts", async () => {
    const app = buildApp({
      clinicOpsDeviceProvider: new UnconfiguredClinicOpsDeviceProvider(),
      clinicOpsAuditRepository: new InMemoryClinicOpsAuditRepository(),
      principalResolver: resolverOf(doctorPrincipal()),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/device-map",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("DEVICE_MAP_UNCONFIGURED");
  });

  it("lets an admin save licensed mappings and rejects vendor SDK", async () => {
    const { app } = memoryApp(adminPrincipal());
    const saved = await app.inject({
      method: "PUT",
      url: "/v1/ops/device-map",
      headers: writeHeaders,
      payload: { mappings: licensedMappings },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.deviceMap).toMatchObject({
      inventoryStrategy: "DEVICE_AGNOSTIC",
      d06bClosed: false,
    });
    expect(saved.json().data.deviceMap.unmappedRoles).toEqual([]);

    const rejected = await app.inject({
      method: "PUT",
      url: "/v1/ops/device-map",
      headers: { ...writeHeaders, "idempotency-key": "ops-key-sdk" },
      payload: {
        mappings: [{ deviceRole: "LABEL_PRINTER", channel: "ZEBRA_SDK" }],
      },
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error.code).toBe("DEVICE_CHANNEL_NOT_LICENSED");
  });

  it("retries a failed print against the same source without mutating it", async () => {
    const { app, provider } = memoryApp();
    provider.seedDeviceMap({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      contractVersion: "aci0132-device-inventory-v1",
      inventoryStrategy: "DEVICE_AGNOSTIC",
      d06bClosed: false,
      mappings: licensedMappings.map((item) => ({
        deviceRole: item.deviceRole,
        channel: item.channel,
      })),
      unmappedRoles: [],
    });
    const failed = await app.inject({
      method: "POST",
      url: "/v1/ops/print-jobs",
      headers: writeHeaders,
      payload: {
        documentKind: "FORMAL_PRESCRIPTION",
        sourceKind: "PRESCRIPTION",
        sourceId: "rx-signed-1",
        encounterId: "enc-1",
        outcome: "FAILED",
        failureCode: "PRINTER_OFFLINE",
      },
    });
    expect(failed.statusCode).toBe(200);
    expect(failed.json().data.printJob.mutatesSource).toBe(false);
    const jobId = failed.json().data.printJob.id as string;
    const retried = await app.inject({
      method: "POST",
      url: `/v1/ops/print-jobs/${jobId}/retry`,
      headers: { ...writeHeaders, "idempotency-key": "ops-retry-1" },
    });
    expect(retried.statusCode).toBe(200);
    expect(retried.json().data.printJob).toMatchObject({
      sourceId: "rx-signed-1",
      attemptNo: 2,
      outcome: "ATTEMPTED",
      mutatesSource: false,
      reprintAuthorized: true,
    });
  });

  it("looks up HID wedge input without dispensing or charging", async () => {
    const { app, provider } = memoryApp();
    provider.seedDeviceMap({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      contractVersion: "aci0132-device-inventory-v1",
      inventoryStrategy: "DEVICE_AGNOSTIC",
      d06bClosed: false,
      mappings: licensedMappings.map((item) => ({
        deviceRole: item.deviceRole,
        channel: item.channel,
      })),
      unmappedRoles: [],
    });
    const matched = await app.inject({
      method: "POST",
      url: "/v1/ops/barcode-scans",
      headers,
      payload: { rawInput: "amox-500\r", purpose: "DRUG_LOOKUP" },
    });
    expect(matched.statusCode).toBe(200);
    expect(matched.json().data.scan).toMatchObject({
      outcome: "MATCHED",
      autoDispense: false,
      autoCharge: false,
      retryable: false,
    });
    const unrecognized = await app.inject({
      method: "POST",
      url: "/v1/ops/barcode-scans",
      headers,
      payload: { rawInput: "unknown-code", purpose: "BATCH_LOOKUP" },
    });
    expect(unrecognized.statusCode).toBe(200);
    expect(unrecognized.json().data.scan).toMatchObject({
      outcome: "UNRECOGNIZED",
      retryable: true,
      autoDispense: false,
    });
  });

  it("denies nurse device-map write, admin print retry, and AI", async () => {
    const nurseWrite = await memoryApp(nursePrincipal()).app.inject({
      method: "PUT",
      url: "/v1/ops/device-map",
      headers: writeHeaders,
      payload: { mappings: licensedMappings },
    });
    expect(nurseWrite.statusCode).toBe(403);

    const adminPrint = await memoryApp(adminPrincipal()).app.inject({
      method: "GET",
      url: "/v1/ops/print-jobs",
      headers,
    });
    expect(adminPrint.statusCode).toBe(403);

    const aiScan = await memoryApp(aiPrincipal()).app.inject({
      method: "POST",
      url: "/v1/ops/barcode-scans",
      headers,
      payload: { rawInput: "amox-500", purpose: "DRUG_LOOKUP" },
    });
    expect(aiScan.statusCode).toBe(403);
  });

  it("fails closed when audit cannot be written", async () => {
    const { app } = memoryApp(
      doctorPrincipal(),
      new FailingClinicOpsAuditRepository(),
    );
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/device-map",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CLINIC_OPS_AUDIT_FAILED");
  });
});
