import { afterEach, describe, expect, it, vi } from "vitest";
import { seededSynthDrugErpMapping } from "../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js";
import { InMemoryDispenseVerificationRepository } from "../adapters/dispensing/in-memory-dispense-verification-repository.js";
import { InMemoryErpNextInventoryWriter } from "../adapters/erpnext/in-memory-erpnext-inventory-writer.js";
import { InMemoryStockPostingRepository } from "../adapters/reliability/in-memory-stock-posting-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { stockPostingUiCopy } from "../domain/stock-posting.js";
import { createDispenseBarcodeScanProof } from "./dispensing.js";
import type { ErpBatchInventorySnapshot } from "../domain/inventory-batch-read-model.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "../domain/prescription.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { ErpNextInventoryReader } from "../ports/erpnext-inventory-reader.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "stock-01",
};

const line: PrescriptionLineInput = {
  lineId: "line-1",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  drugCode: "SYNTH-DRUG-A",
  drugDisplayName: "合成阿莫西林",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  doseUnitLabel: "毫克",
  route: "oral",
  routeLabel: "口服",
  frequency: "tid",
  frequencyLabel: "每日三次",
  durationDays: "5",
  totalQuantity: "10",
  dispensingUnit: "tablet",
  dispensingUnitLabel: "片",
};

const synthFefoIdentity = {
  sourceVersion: "erp-synthetic-v1",
  validUntil: "2026-09-06T16:35:00.000Z",
  asOfDate: "2026-09-07",
  batchId: "batch-safe",
  batchNumber: "LOT-SAFE",
  warehouseCode: "WH-A",
  expiryDate: "2026-12-01",
  allocatedBaseQuantity: "10",
  baseStockUnit: "片",
  conversionTableVersion: "synthetic-uom-v1",
} as const;

const confirmation = {
  confirmedPatientId: "patient-7",
  secondVerificationAcknowledged: true,
  lines: [
    {
      lineId: "line-1",
      drugCode: "SYNTH-DRUG-A",
      drugDisplayName: "合成阿莫西林",
      erpItemCode: "SYNTH-DRUG-A",
      requestedQuantity: "10",
      requestedUnit: "片",
      selectedBatchId: "batch-safe",
      selectedExpiryDate: "2026-12-01",
      actualBaseQuantity: "10",
      fefoAllocationIdentity: synthFefoIdentity,
      scannedBarcode: "SYNTH-DRUG-A",
      barcodeScanProof: createDispenseBarcodeScanProof(
        "test-audit-key",
        {
          context: { tenantId: "tenant-a", clinicId: "clinic-a" },
          actorId: "doctor-1",
          encounterId: "encounter-7",
          prescriptionId: "rx-1",
          prescriptionVersion: 2,
          lineId: "line-1",
          barcode: "SYNTH-DRUG-A",
        },
        Date.parse("2026-09-06T16:30:00.000Z"),
      ),
    },
  ],
};

const fullDeduct = {
  operation: "DEDUCT",
  postingKind: "FULL",
  acknowledged: true,
  lines: [
    {
      lineId: "line-1",
      erpItemCode: "SYNTH-DRUG-A",
      selectedBatchId: "batch-safe",
      selectedExpiryDate: "2026-12-01",
      actualBaseQuantity: "10",
      fefoAllocationIdentity: synthFefoIdentity,
    },
  ],
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function gateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-7",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn(),
    syncFormalMedicationRequest: vi.fn().mockResolvedValue({
      medicationRequestIds: ["mr-1"],
    }),
    syncMedicationDispense: vi.fn().mockResolvedValue({
      medicationDispenseId: "md-1",
    }),
  };
}

function signedDraft(): PrescriptionDraft {
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "SIGNED",
    version: 2,
    authorId: "doctor-1",
    lines: [line],
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash: prescriptionContentHash([line]),
      updatedAt: "2026-09-07T00:00:00.000Z",
    },
    uiCopy: prescriptionUiCopy,
    signGate: {
      allowed: false,
      code: "ALREADY_SIGNED",
      message: "该处方已签署。",
    },
    signedAt: "2026-09-07T00:05:00.000Z",
    signedBy: "doctor-1",
    medicationRequestIds: ["mr-1"],
    updatedAt: "2026-09-07T00:05:00.000Z",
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
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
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
      mappings: [{ role: "DISPENSE", sourceUnit: "片", factorToBase: "1" }],
    },
    batches: [
      {
        batchId: "batch-safe",
        batchNumber: "LOT-SAFE",
        warehouseCode: "WH-A",
        locationCode: null,
        expiryDate: "2026-12-01",
        qualityStatus: "AVAILABLE",
        availableBaseQuantity: "30",
        baseStockUnit: "片",
      },
    ],
  };
}

async function verifiedApp(overrides: Parameters<typeof buildApp>[0] = {}) {
  const created = buildApp({
    clinicalGateway: gateway(),
    prescriptionDraftRepository: {
      findDraft: vi.fn().mockResolvedValue(signedDraft()),
      saveDraft: vi.fn(),
      bindSafety: vi.fn(),
      signDraft: vi.fn(),
      declineDraft: vi.fn(),
    } satisfies PrescriptionDraftRepository,
    dispenseVerificationRepository:
      new InMemoryDispenseVerificationRepository(),
    stockPostingRepository: new InMemoryStockPostingRepository(),
    erpNextInventoryReader: {
      readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
    } satisfies ErpNextInventoryReader,
    erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
    clinicProfileReadPort: {
      read: vi.fn().mockResolvedValue({
        state: "configured",
        profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
      }),
    } as ClinicProfileReadPort,
    principalResolver: {
      resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
    } satisfies PrincipalResolver,
    clinicalRecordAuditRepository: {
      append: vi.fn(async () => undefined),
    },
    clinicalAuditOperationKey: "test-audit-key",
    inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
    clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    ...overrides,
  });
  apps.push(created);
  const verified = await created.inject({
    method: "POST",
    url: "/v1/encounters/encounter-7/dispense-verification",
    headers: { ...headers, "idempotency-key": "verify-1" },
    payload: confirmation,
  });
  expect(verified.statusCode).toBe(200);
  return created;
}

describe("stock posting API", () => {
  it("stays closed unless the stock posting repository is configured", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      },
      dispenseVerificationRepository:
        new InMemoryDispenseVerificationRepository(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      },
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "STOCK_POSTING_UNCONFIGURED" },
    });
  });

  it("posts a full ERP deduction and MedicationDispense after verification", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const records: ClinicalRecordAuditInput[] = [];
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalRecordAuditRepository: {
        append: vi.fn(async (input: ClinicalRecordAuditInput) => {
          records.push(input);
        }),
      } satisfies ClinicalRecordAuditRepository,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        posting: { operation: "DEDUCT", status: "POSTED", stockMutated: true },
        stockPostingStatus: "POSTED",
        stockMutated: true,
        replayed: false,
      },
    });
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
    expect(records.map((item) => item.action)).toContain("DISPENSE_STOCK_POST");
  });

  it("rejects posting when the live FEFO snapshot version changed", async () => {
    const reader = {
      readBatchInventory: vi
        .fn()
        .mockResolvedValueOnce(snapshot())
        .mockResolvedValueOnce({
          ...snapshot(),
          sourceVersion: "erp-synthetic-v2",
        }),
    } satisfies ErpNextInventoryReader;
    const app = await verifiedApp({ erpNextInventoryReader: reader });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "FEFO_SNAPSHOT_STALE" },
    });
  });

  it("replays the same idempotency key without a second ERP write", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({ erpNextInventoryWriter: writer });
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json().data.replayed).toBe(true);
    expect(writer.postCalls).toBe(1);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
  });

  it("does not replay a posting from another encounter under the same clinic key", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const clinical = gateway();
    clinical.getEncounter = vi.fn(async (_context, id) => ({
      id,
      patientId: id === "encounter-7" ? "patient-7" : "patient-8",
      status: "in-progress" as const,
      startedAt: "2026-08-13T00:00:00.000Z",
    }));
    const app = await verifiedApp({
      clinicalGateway: clinical,
      erpNextInventoryWriter: writer,
    });
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(first.statusCode).toBe(200);
    const other = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-8/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe("IDEMPOTENCY_KEY_REUSE");
    expect(writer.postCalls).toBe(1);
  });

  it("queries ERP after timeout-after-success instead of deducting twice", async () => {
    const writer = new InMemoryErpNextInventoryWriter("timeout-after-success");
    const app = await verifiedApp({ erpNextInventoryWriter: writer });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(200);
    expect(writer.postCalls).toBe(1);
    expect(writer.queryCalls).toBe(1);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
    expect(response.json().data.stockMutated).toBe(true);
  });

  it("enters pending reconciliation when ERP outcome stays unknown", async () => {
    const writer = new InMemoryErpNextInventoryWriter("timeout-unknown");
    const app = await verifiedApp({ erpNextInventoryWriter: writer });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "STOCK_POSTING_OUTCOME_UNKNOWN" },
    });
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(replay.statusCode).toBe(503);
    expect(replay.json().error.code).toBe("STOCK_POSTING_OUTCOME_UNKNOWN");
    const pending = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(pending.json().data.postings[0].status).toBe(
      "PENDING_RECONCILIATION",
    );
  });

  it("reports an ERP idempotency conflict without calling it negative stock", async () => {
    const app = await verifiedApp({
      erpNextInventoryWriter: {
        postMovement: vi.fn().mockResolvedValue({
          outcome: "REJECTED",
          rejectionCode: "IDEMPOTENCY_CONFLICT",
        }),
        queryMovement: vi.fn(),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "IDEMPOTENCY_CONFLICT",
        message: expect.stringContaining("幂等引用"),
      },
    });
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.json().error.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("supports partial deduct, return, and cancel remainder", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({ erpNextInventoryWriter: writer });
    const partial = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "partial-1" },
      payload: {
        operation: "DEDUCT",
        postingKind: "PARTIAL",
        reasonCode: "PARTIAL_SUPPLY",
        acknowledged: true,
        lines: [
          {
            ...fullDeduct.lines[0],
            actualBaseQuantity: "4",
            fefoAllocationIdentity: {
              ...synthFefoIdentity,
              allocatedBaseQuantity: "4",
            },
          },
        ],
      },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().data.stockPostingStatus).toBe("PARTIALLY_DISPENSED");
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("26");
    const postingId = partial.json().data.posting.id as string;
    const returned = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "return-1" },
      payload: {
        operation: "RETURN",
        relatedPostingId: postingId,
        reasonCode: "DISPENSE_ERROR",
        acknowledged: true,
        lines: [
          {
            ...fullDeduct.lines[0],
            actualBaseQuantity: "4",
            fefoAllocationIdentity: {
              ...synthFefoIdentity,
              allocatedBaseQuantity: "4",
            },
          },
        ],
      },
    });
    expect(returned.statusCode).toBe(200);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
    const cancelled = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "cancel-1" },
      payload: {
        operation: "CANCEL_REMAINDER",
        reasonCode: "PATIENT_UNAVAILABLE",
        acknowledged: true,
        lines: [{ ...fullDeduct.lines[0], actualBaseQuantity: "10" }],
      },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().data.stockPostingStatus).toBe("CANCELLED");
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
  });

  it("rejects negative stock, admin, AI, and unverified posting", async () => {
    const writer = new InMemoryErpNextInventoryWriter("reject-negative");
    const app = await verifiedApp({ erpNextInventoryWriter: writer });
    const rejected = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error.code).toBe("NEGATIVE_STOCK_FORBIDDEN");
    const rejectedReplay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(rejectedReplay.statusCode).toBe(409);
    expect(rejectedReplay.json().error.code).toBe("NEGATIVE_STOCK_FORBIDDEN");
    expect(writer.postCalls).toBe(1);

    const forbiddenApp = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      },
      dispenseVerificationRepository:
        new InMemoryDispenseVerificationRepository(),
      stockPostingRepository: new InMemoryStockPostingRepository(),
      erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            id: "admin-1",
            roleAssignments: [
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicalQualifications: [],
          }),
        ),
      },
    });
    apps.push(forbiddenApp);
    const admin = await forbiddenApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "admin-01" },
      payload: fullDeduct,
    });
    expect(admin.statusCode).toBe(403);

    const aiApp = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      },
      dispenseVerificationRepository:
        new InMemoryDispenseVerificationRepository(),
      stockPostingRepository: new InMemoryStockPostingRepository(),
      erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "ai-1",
          roleAssignments: [],
          clinicMemberships: [
            { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
          ],
          clinicalQualifications: [],
        }),
      },
    });
    apps.push(aiApp);
    const ai = await aiApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "ai-actor-1" },
      payload: fullDeduct,
    });
    expect(ai.statusCode).toBe(403);

    const unverified = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      },
      dispenseVerificationRepository:
        new InMemoryDispenseVerificationRepository(),
      stockPostingRepository: new InMemoryStockPostingRepository(),
      erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      },
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(unverified);
    const missing = await unverified.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().error.code).toBe("NOT_VERIFIED");
    expect(stockPostingUiCopy.notVerified).toContain("核验");
  });

  it("keeps ERP stock pending when a FHIR response fails and the original key cannot be found", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalGateway: {
        ...gateway(),
        syncMedicationDispense: vi
          .fn()
          .mockRejectedValue(new Error("FHIR response lost")),
        queryMedicationDispense: vi.fn().mockResolvedValue(undefined),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("STOCK_POSTING_OUTCOME_UNKNOWN");
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
    expect(writer.postCalls).toBe(1);
    const state = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(state.json().data.postings[0].status).toBe("PENDING_RECONCILIATION");
  });

  it("finishes with the original FHIR record after a lost FHIR response is read back", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const query = vi
      .fn()
      .mockResolvedValue({ medicationDispenseId: "md-original" });
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalGateway: {
        ...gateway(),
        syncMedicationDispense: vi
          .fn()
          .mockRejectedValue(new Error("FHIR response lost")),
        queryMedicationDispense: query,
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.posting.fhirMedicationDispenseId).toBe(
      "md-original",
    );
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyReference: "stock-01" }),
    );
    expect(writer.postCalls).toBe(1);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
  });

  it("compensates when FHIR synchronization is not configured before any FHIR write", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const clinical = gateway();
    clinical.syncMedicationDispense = undefined;
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalGateway: clinical,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "MEDICATION_DISPENSE_SYNC_UNCONFIGURED",
    );
    expect(writer.postCalls).toBe(2);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(replay.statusCode).toBe(503);
    expect(replay.json().error.code).toBe(
      "MEDICATION_DISPENSE_SYNC_UNCONFIGURED",
    );
    expect(writer.postCalls).toBe(2);
  });

  it("fails closed when audit log append fails and prevents ERP deduction", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalRecordAuditRepository: {
        append: vi.fn(async (input: ClinicalRecordAuditInput) => {
          if (input.action === "DISPENSE_STOCK_POST") {
            throw new Error("Audit storage unavailable");
          }
        }),
      } satisfies ClinicalRecordAuditRepository,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "audit-fail-key-1" },
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "DISPENSE_AUDIT_FAILED",
        message: expect.stringContaining("审计写入失败"),
      },
    });
    expect(writer.postCalls).toBe(0);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
  });

  it("keeps the original operation pending when terminal audit fails after ERP and FHIR succeeded", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({
      erpNextInventoryWriter: writer,
      clinicalRecordAuditRepository: {
        append: vi.fn(async (input: ClinicalRecordAuditInput) => {
          if (
            input.action === "DISPENSE_STOCK_POST" &&
            input.outcome === "SUCCEEDED"
          ) {
            throw new Error("terminal audit unavailable");
          }
        }),
      },
    });
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(first.statusCode).toBe(503);
    expect(first.json().error.code).toBe("DISPENSE_AUDIT_FAILED");
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
    const state = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(state.json().data.postings[0]).toMatchObject({
      status: "PENDING_RECONCILIATION",
      stockMutated: true,
    });
    const another = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "stock-other" },
      payload: fullDeduct,
    });
    expect(another.statusCode).toBe(409);
    expect(another.json().error.code).toBe("PENDING_RECONCILIATION");
    expect(writer.postCalls).toBe(1);
  });

  it("reserves the encounter before two different keys can deduct the same verified quantity", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const app = await verifiedApp({
      erpNextInventoryWriter: {
        postMovement: async (input) => {
          started();
          await barrier;
          return writer.postMovement(input);
        },
        queryMovement: (input) => writer.queryMovement(input),
      },
    });
    const firstPromise = app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    await entered;
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "stock-second" },
      payload: fullDeduct,
    });
    release();
    const first = await firstPromise;
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("PENDING_RECONCILIATION");
    expect(writer.postCalls).toBe(1);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
  });

  it("continues after a lost ERP response once the original movement is read back", async () => {
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({
      erpNextInventoryWriter: {
        postMovement: async (input) => {
          await writer.postMovement(input);
          throw new Error("response lost");
        },
        queryMovement: (input) => writer.queryMovement(input),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(200);
    expect(writer.postCalls).toBe(1);
    expect(writer.queryCalls).toBe(1);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("20");
    expect(response.json().data.posting.status).toBe("POSTED");
  });

  it("stays pending when a lost ERP response cannot be read back", async () => {
    let posts = 0;
    const app = await verifiedApp({
      erpNextInventoryWriter: {
        postMovement: async () => {
          posts += 1;
          throw new Error("response lost");
        },
        queryMovement: async () => ({ outcome: "UNKNOWN" }),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("STOCK_POSTING_OUTCOME_UNKNOWN");
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(replay.statusCode).toBe(503);
    expect(replay.json().error.code).toBe("STOCK_POSTING_OUTCOME_UNKNOWN");
    expect(posts).toBe(1);
    const state = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(state.json().data.postings[0]).toMatchObject({
      status: "PENDING_RECONCILIATION",
      stockMutated: true,
    });
  });

  it("records a definitive rejection when read-back proves the ERP movement was refused", async () => {
    let posts = 0;
    const app = await verifiedApp({
      erpNextInventoryWriter: {
        postMovement: async () => {
          posts += 1;
          throw new Error("response lost");
        },
        queryMovement: async () => ({
          outcome: "REJECTED",
          rejectionCode: "BATCH_QUARANTINED",
        }),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("BATCH_QUARANTINED");
    const state = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(state.json().data.postings[0]).toMatchObject({
      status: "FAILED",
      stockMutated: false,
      failureCode: "BATCH_QUARANTINED",
    });
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.json().error.code).toBe("BATCH_QUARANTINED");
    expect(posts).toBe(1);
  });

  it("preserves the reservation when the database commit acknowledgement is lost", async () => {
    class LostCommitRepository extends InMemoryStockPostingRepository {
      override async reserve(
        input: Parameters<InMemoryStockPostingRepository["reserve"]>[0],
      ) {
        await super.reserve(input);
        throw new Error("commit acknowledgement lost");
      }
    }
    const writer = new InMemoryErpNextInventoryWriter();
    const app = await verifiedApp({
      stockPostingRepository: new LostCommitRepository(),
      erpNextInventoryWriter: writer,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
      payload: fullDeduct,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("STOCK_POSTING_OUTCOME_UNKNOWN");
    expect(writer.postCalls).toBe(0);
    const state = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers,
    });
    expect(state.json().data.postings[0].status).toBe("POSTING");
    expect(state.json().data.gate.code).toBe("PENDING_RECONCILIATION");
  });

  it("blocks stock posting when verification was prevented by unmapped drug catalog item", async () => {
    const { InMemoryClinicalDrugErpMappingRepository } =
      await import("../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js");
    const emptyMapping = new InMemoryClinicalDrugErpMappingRepository();
    const writer = new InMemoryErpNextInventoryWriter();
    const app = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      } satisfies PrescriptionDraftRepository,
      dispenseVerificationRepository:
        new InMemoryDispenseVerificationRepository(),
      stockPostingRepository: new InMemoryStockPostingRepository(),
      erpNextInventoryReader: {
        readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
      } satisfies ErpNextInventoryReader,
      erpNextInventoryWriter: writer,
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      } satisfies PrincipalResolver,
      clinicalRecordAuditRepository: {
        append: vi.fn(async () => undefined),
      },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: emptyMapping,
    });
    apps.push(app);

    // Verification fails closed because mapping is not established
    const verifyRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "verify-empty-mapping" },
      payload: confirmation,
    });
    expect(verifyRes.statusCode).toBe(409);
    expect(verifyRes.json().error.code).toBe(
      "DRUG_ERP_MAPPING_NOT_ESTABLISHED",
    );

    // Consequently stock posting is blocked with NOT_VERIFIED and zero ERP mutation
    const postRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/stock-postings",
      headers: { ...headers, "idempotency-key": "post-empty-mapping" },
      payload: fullDeduct,
    });
    expect(postRes.statusCode).toBe(409);
    expect(postRes.json().error.code).toBe("NOT_VERIFIED");
    expect(writer.postCalls).toBe(0);
    expect(writer.balances.get("SYNTH-DRUG-A:batch-safe")).toBe("30");
  });
});
