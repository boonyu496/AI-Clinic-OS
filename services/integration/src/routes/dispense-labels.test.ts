import { afterEach, describe, expect, it, vi } from "vitest";
import { seededSynthDrugErpMapping } from "../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js";
import { InMemoryDispenseVerificationRepository } from "../adapters/dispensing/in-memory-dispense-verification-repository.js";
import { InMemoryErpNextInventoryWriter } from "../adapters/erpnext/in-memory-erpnext-inventory-writer.js";
import { SyntheticLicensedDrugLeafletProvider } from "../adapters/knowledge/synthetic-licensed-drug-leaflet-provider.js";
import { InMemoryStockPostingRepository } from "../adapters/reliability/in-memory-stock-posting-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { dispenseLabelCopy } from "../domain/dispense-label.js";
import { dispenseLeafletCopy } from "../domain/dispense-leaflet.js";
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
  "idempotency-key": "label-01",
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
      fefoAllocationIdentity: {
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
      },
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
      fefoAllocationIdentity: {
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
      },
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
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1990-01-15",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    }),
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

async function confirmationWithBarcodeScan(app: ReturnType<typeof buildApp>) {
  const scanned = await app.inject({
    method: "POST",
    url: "/v1/encounters/encounter-7/dispense-barcode-scan",
    headers,
    payload: { rawBarcode: "SYNTH-DRUG-A", lineId: "line-1" },
  });
  expect(scanned.statusCode).toBe(200);
  return {
    ...confirmation,
    lines: [
      {
        ...confirmation.lines[0],
        scannedBarcode: scanned.json().data.scannedBarcode as string,
        barcodeScanProof: scanned.json().data.scanProof as string,
      },
    ],
  };
}

async function postedApp(overrides: Parameters<typeof buildApp>[0] = {}) {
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
    licensedDrugLeafletProvider: new SyntheticLicensedDrugLeafletProvider(
      () => new Date("2026-09-08T00:00:00.000Z"),
    ),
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
    headers: { ...headers, "idempotency-key": "verify-01" },
    payload: await confirmationWithBarcodeScan(created),
  });
  if (verified.statusCode !== 200) {
    throw new Error(`verify failed ${verified.statusCode}: ${verified.body}`);
  }
  expect(verified.statusCode).toBe(200);
  const posted = await created.inject({
    method: "POST",
    url: "/v1/encounters/encounter-7/stock-postings",
    headers: { ...headers, "idempotency-key": "stock-01" },
    payload: fullDeduct,
  });
  if (posted.statusCode !== 200) {
    throw new Error(
      `stock posting failed ${posted.statusCode}: ${posted.body}`,
    );
  }
  expect(posted.statusCode).toBe(200);
  return created;
}

describe("dispense label and leaflet API", () => {
  it("prints a label only after verified stock posting", async () => {
    const records: ClinicalRecordAuditInput[] = [];
    const app = await postedApp({
      clinicalRecordAuditRepository: {
        append: vi.fn(async (input: ClinicalRecordAuditInput) => {
          records.push(input);
        }),
      } satisfies ClinicalRecordAuditRepository,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.document.documentTitle).toBe("发药用药标签");
    expect(response.json().data.html).toContain("LOT-SAFE");
    expect(records.map((item) => item.action)).toContain(
      "DISPENSE_LABEL_PRINT",
    );
  });

  it("refuses labels before posting and for expired batches", async () => {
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
      erpNextInventoryReader: {
        readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
      },
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      },
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(unverified);
    const missing = await unverified.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
    });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().error.code).toBe("NOT_VERIFIED");

    const dispenseRepo = new InMemoryDispenseVerificationRepository();
    const stockRepo = new InMemoryStockPostingRepository();
    const seed = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      } satisfies PrescriptionDraftRepository,
      dispenseVerificationRepository: dispenseRepo,
      stockPostingRepository: stockRepo,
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
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(seed);
    expect(
      (
        await seed.inject({
          method: "POST",
          url: "/v1/encounters/encounter-7/dispense-verification",
          headers: { ...headers, "idempotency-key": "verify-exp" },
          payload: await confirmationWithBarcodeScan(seed),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await seed.inject({
          method: "POST",
          url: "/v1/encounters/encounter-7/stock-postings",
          headers: { ...headers, "idempotency-key": "stock-exp" },
          payload: fullDeduct,
        })
      ).statusCode,
    ).toBe(200);
    const expired = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      } satisfies PrescriptionDraftRepository,
      dispenseVerificationRepository: dispenseRepo,
      stockPostingRepository: stockRepo,
      erpNextInventoryReader: {
        readBatchInventory: vi.fn().mockResolvedValue({
          ...snapshot(),
          batches: [
            {
              ...snapshot().batches[0]!,
              expiryDate: "2026-08-01",
            },
          ],
        }),
      } satisfies ErpNextInventoryReader,
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      } satisfies PrincipalResolver,
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(expired);
    const expiredResponse = await expired.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
    });
    expect(expiredResponse.statusCode).toBe(409);
    expect(expiredResponse.json().error.code).toBe("BATCH_EXPIRED");
    expect(expiredResponse.json().error.message).toBe(
      dispenseLabelCopy.batchExpired,
    );
  });

  it("lets a nurse print labels and view leaflets but rejects clinic admin", async () => {
    const nurseApp = await postedApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            id: "nurse-1",
            roleAssignments: [
              {
                role: "NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicalQualifications: [
              {
                type: "REGISTERED_NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
          }),
        ),
      },
    });
    const nursePrint = await nurseApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
    });
    expect(nursePrint.statusCode).toBe(200);

    const dispenseRepo = new InMemoryDispenseVerificationRepository();
    const stockRepo = new InMemoryStockPostingRepository();
    const doctorSeed = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      } satisfies PrescriptionDraftRepository,
      dispenseVerificationRepository: dispenseRepo,
      stockPostingRepository: stockRepo,
      erpNextInventoryReader: {
        readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
      } satisfies ErpNextInventoryReader,
      erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
      licensedDrugLeafletProvider: new SyntheticLicensedDrugLeafletProvider(),
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
      } satisfies PrincipalResolver,
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(doctorSeed);
    expect(
      (
        await doctorSeed.inject({
          method: "POST",
          url: "/v1/encounters/encounter-7/dispense-verification",
          headers: { ...headers, "idempotency-key": "verify-admin" },
          payload: await confirmationWithBarcodeScan(doctorSeed),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await doctorSeed.inject({
          method: "POST",
          url: "/v1/encounters/encounter-7/stock-postings",
          headers: { ...headers, "idempotency-key": "stock-admin" },
          payload: fullDeduct,
        })
      ).statusCode,
    ).toBe(200);
    const adminApp = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: {
        findDraft: vi.fn().mockResolvedValue(signedDraft()),
        saveDraft: vi.fn(),
        bindSafety: vi.fn(),
        signDraft: vi.fn(),
        declineDraft: vi.fn(),
      } satisfies PrescriptionDraftRepository,
      dispenseVerificationRepository: dispenseRepo,
      stockPostingRepository: stockRepo,
      erpNextInventoryReader: {
        readBatchInventory: vi.fn().mockResolvedValue(snapshot()),
      } satisfies ErpNextInventoryReader,
      licensedDrugLeafletProvider: new SyntheticLicensedDrugLeafletProvider(),
      clinicProfileReadPort: {
        read: vi.fn().mockResolvedValue({
          state: "configured",
          profile: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
        }),
      } as ClinicProfileReadPort,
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
      } satisfies PrincipalResolver,
      clinicalRecordAuditRepository: { append: vi.fn(async () => undefined) },
      clinicalAuditOperationKey: "test-audit-key",
      inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
      clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    });
    apps.push(adminApp);
    const adminPrint = await adminApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
    });
    expect(adminPrint.statusCode).toBe(403);
    expect(adminPrint.json().error.code).toBe("DISPENSE_LABEL_FORBIDDEN");
  });

  it("returns licensed leaflet summaries without creating a patient record", async () => {
    const app = await postedApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-leaflets",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.isPatientRecord).toBe(false);
    expect(response.json().data.leaflets[0]).toMatchObject({
      available: true,
      licenseKind: "SYNTHETIC_TEST_ONLY",
      isPatientRecord: false,
    });
    expect(response.json().data.uiCopy.leafletNotPatientRecord).toBe(
      dispenseLeafletCopy.leafletNotPatientRecord,
    );
  });

  it("fails closed when label audit cannot be written", async () => {
    const app = await postedApp({
      clinicalRecordAuditRepository: {
        append: vi.fn(async (input: ClinicalRecordAuditInput) => {
          if (
            input.action === "DISPENSE_LABEL_PRINT" ||
            input.action === "DISPENSE_LABEL_PREVIEW"
          ) {
            throw new Error("audit down");
          }
        }),
      },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-labels",
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("DISPENSE_AUDIT_FAILED");
    expect(response.json().error.message).not.toContain("合成阿莫西林");
  });
});
