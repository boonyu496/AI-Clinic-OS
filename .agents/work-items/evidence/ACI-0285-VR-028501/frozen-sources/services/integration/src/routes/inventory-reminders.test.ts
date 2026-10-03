import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FailingInventoryReminderAuditRepository,
  InMemoryInventoryReminderAuditRepository,
} from "../adapters/inventory-reminders/in-memory-inventory-reminder-audit-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ErpBatchInventorySnapshot } from "../domain/inventory-batch-read-model.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "inventory-reminder-1",
};
const now = () => new Date("2026-09-07T16:30:00.000Z");

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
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

function resolverOf(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function snapshot(erpItemCode = "SYNTH-DRUG-A"): ErpBatchInventorySnapshot {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    erpItemCode,
    sourceSystem: "ERPNEXT_MARLEY",
    sourceVersion: "erp-synthetic-v1",
    sourceUpdatedAt: "2026-09-07T16:29:00.000Z",
    validUntil: "2026-09-07T16:35:00.000Z",
    unitConversionTable: {
      version: "synthetic-uom-v1",
      erpItemCode,
      baseStockUnit: "片",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      expiresAt: null,
      mappings: [{ role: "DISPENSE", sourceUnit: "片", factorToBase: "1" }],
    },
    batches: [
      {
        batchId: "batch-near",
        batchNumber: "LOT-NEAR",
        warehouseCode: "WH-A",
        locationCode: "BIN-1",
        expiryDate: "2026-09-20",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "12",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-expired",
        batchNumber: "LOT-OLD",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-09-07",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "8",
        baseStockUnit: "片",
      },
      {
        batchId: "batch-quarantined",
        batchNumber: "LOT-Q",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-10-01",
        qualityStatus: "QUARANTINED",
        availableBaseQuantity: "3",
        baseStockUnit: "片",
      },
    ],
  };
}

function memoryApp(
  principal: AuthenticatedPrincipal = doctorPrincipal(),
  overrides: {
    reader?: ErpNextInventoryReader;
    itemCodes?: readonly string[];
    audit?:
      | InMemoryInventoryReminderAuditRepository
      | FailingInventoryReminderAuditRepository;
  } = {},
) {
  const audit =
    overrides.audit ?? new InMemoryInventoryReminderAuditRepository();
  const app = buildApp({
    principalResolver: resolverOf(principal),
    erpNextInventoryReader: overrides.reader ?? {
      readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
    },
    inventoryReminderErpItemCodes: overrides.itemCodes ?? ["SYNTH-DRUG-A"],
    inventoryReminderAuditRepository: audit,
    now,
  });
  apps.push(app);
  return { app, audit };
}

describe("inventory reminder routes", () => {
  it("returns identifier-only near-expiry, expired and quarantined reminders", async () => {
    const { app, audit } = memoryApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      data: {
        board: {
          informationalOnly: boolean;
          catalogStatus: string;
          counts: Record<string, number>;
        };
      };
    };
    expect(body.data.board.informationalOnly).toBe(true);
    expect(body.data.board.catalogStatus).toBe("CONFIGURED");
    expect(body.data.board.counts).toEqual({
      nearExpiry: 1,
      expiredAvailable: 1,
      quarantined: 1,
    });
    expect(JSON.stringify(body)).not.toMatch(
      /availableBaseQuantity|"12"|BIN-1|阿莫西林/,
    );
    expect(
      (audit as InMemoryInventoryReminderAuditRepository).records.map(
        (record) => record.outcome,
      ),
    ).toEqual(["ATTEMPTED", "SUCCEEDED"]);
  });

  it("lets a nurse and clinic admin read reminders", async () => {
    for (const principal of [nursePrincipal(), adminPrincipal()]) {
      const { app } = memoryApp(principal);
      const response = await app.inject({
        method: "GET",
        url: "/v1/ops/inventory-reminders",
        headers,
      });
      expect(response.statusCode).toBe(200);
    }
  });

  it("rejects AI and fails closed when ERP or audit is unconfigured", async () => {
    const aiApp = memoryApp(aiPrincipal()).app;
    const aiResponse = await aiApp.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(aiResponse.statusCode).toBe(403);
    expect(aiResponse.json()).toMatchObject({
      error: { code: "INVENTORY_REMINDER_ACCESS_FORBIDDEN" },
    });

    const unconfigured = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      inventoryReminderAuditRepository:
        new InMemoryInventoryReminderAuditRepository(),
      now,
    });
    apps.push(unconfigured);
    const missingReader = await unconfigured.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(missingReader.statusCode).toBe(503);
    expect(missingReader.json()).toMatchObject({
      error: { code: "INVENTORY_REMINDERS_UNCONFIGURED" },
    });

    const failingAudit = memoryApp(doctorPrincipal(), {
      audit: new FailingInventoryReminderAuditRepository(),
    }).app;
    const audited = await failingAudit.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(audited.statusCode).toBe(503);
    expect(audited.json()).toMatchObject({
      error: { code: "INVENTORY_REMINDERS_AUDIT_FAILED" },
    });
    expect(audited.json().data).toBeUndefined();
  });

  it("returns an empty configured-empty list and skips failed item reads", async () => {
    const empty = memoryApp(doctorPrincipal(), { itemCodes: [] });
    const emptyResponse = await empty.app.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(emptyResponse.statusCode).toBe(200);
    expect(emptyResponse.json()).toMatchObject({
      data: {
        board: {
          catalogStatus: "UNCONFIGURED_ITEM_LIST",
          counts: { nearExpiry: 0, expiredAvailable: 0, quarantined: 0 },
        },
      },
    });

    const reader: ErpNextInventoryReader = {
      readBatchInventory: vi
        .fn()
        .mockRejectedValueOnce(
          new ErpNextInventoryReadError("ERPNEXT_INVENTORY_UNAVAILABLE", true),
        )
        .mockResolvedValueOnce(snapshot("SYNTH-DRUG-B")),
    };
    const { app } = memoryApp(doctorPrincipal(), {
      reader,
      itemCodes: ["SYNTH-DRUG-A", "SYNTH-DRUG-B"],
    });
    const partial = await app.inject({
      method: "GET",
      url: "/v1/ops/inventory-reminders",
      headers,
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().data.board.counts.nearExpiry).toBe(1);
  });
});
