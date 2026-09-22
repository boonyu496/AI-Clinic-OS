import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryDispenseVerificationRepository } from "../adapters/dispensing/in-memory-dispense-verification-repository.js";
import { seededSynthDrugErpMapping } from "../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { dispenseUiCopy } from "../domain/dispensing.js";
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
  "idempotency-key": "dispense-1",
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
  };
}

function signedDraft(
  overrides: Partial<PrescriptionDraft> = {},
): PrescriptionDraft {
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
    ...overrides,
  };
}

function prescriptionRepo(
  draft: PrescriptionDraft = signedDraft(),
): PrescriptionDraftRepository {
  return {
    findDraft: vi.fn().mockResolvedValue(draft),
    saveDraft: vi.fn(),
    bindSafety: vi.fn(),
    signDraft: vi.fn(),
    declineDraft: vi.fn(),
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

function nursePrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "nurse-1",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      { type: "REGISTERED_NURSE", ...scope, active: true },
    ],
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

function principalOf(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function auditRepo(
  records: ClinicalRecordAuditInput[] = [],
): ClinicalRecordAuditRepository {
  return {
    append: vi.fn(async (input) => {
      records.push(input);
    }),
  };
}

function snapshot(
  overrides: Partial<ErpBatchInventorySnapshot> = {},
): ErpBatchInventorySnapshot {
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
    ...overrides,
  };
}

function inventoryReader(
  result: ErpBatchInventorySnapshot = snapshot(),
): ErpNextInventoryReader & { readBatchInventory: ReturnType<typeof vi.fn> } {
  return { readBatchInventory: vi.fn().mockResolvedValue(result) };
}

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

async function appWith(overrides: Parameters<typeof buildApp>[0] = {}) {
  const created = buildApp({
    clinicalGateway: gateway(),
    prescriptionDraftRepository: prescriptionRepo(),
    dispenseVerificationRepository:
      new InMemoryDispenseVerificationRepository(),
    erpNextInventoryReader: inventoryReader(),
    clinicProfileReadPort: clinicProfile(),
    principalResolver: principalOf(doctorPrincipal()),
    clinicalRecordAuditRepository: auditRepo(),
    clinicalAuditOperationKey: "test-audit-key",
    inventoryBatchNow: () => new Date("2026-09-06T16:30:00.000Z"),
    clinicalDrugErpMappingRepository: seededSynthDrugErpMapping(),
    ...overrides,
  });
  apps.push(created);
  return created;
}

describe("dispense verification API", () => {
  it("stays closed unless the dispense repository is configured", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      prescriptionDraftRepository: prescriptionRepo(),
      principalResolver: principalOf(doctorPrincipal()),
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DISPENSE_WORKFLOW_UNCONFIGURED" },
    });
  });

  it("lets a doctor complete a second verification without mutating stock", async () => {
    const records: ClinicalRecordAuditInput[] = [];
    const reader = inventoryReader();
    const app = await appWith({
      erpNextInventoryReader: reader,
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        verification: {
          verificationKind: "SELF_DISPENSE_VERIFIED",
          actorRole: "DOCTOR",
          stockPostingStatus: "NOT_POSTED",
          stockMutated: false,
        },
        stockMutated: false,
      },
    });
    expect(reader.readBatchInventory).toHaveBeenCalled();
    expect(records.map((item) => item.outcome)).toEqual([
      "ATTEMPTED",
      "SUCCEEDED",
    ]);
    expect(records.every((item) => item.action === "DISPENSE_VERIFY")).toBe(
      true,
    );
  });

  it("lets a nurse verify a signed prescription but never sign", async () => {
    const app = await appWith({
      principalResolver: principalOf(nursePrincipal()),
    });
    const verified = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({
      data: {
        verification: {
          verificationKind: "NURSE_DISPENSE_VERIFIED",
          actorRole: "NURSE",
        },
      },
    });
    const signed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: { ...headers, "idempotency-key": "sign-1" },
      payload: {},
    });
    expect(signed.statusCode).toBe(403);
  });

  it("denies clinic admin and AI principals before reading ERP", async () => {
    const reader = inventoryReader();
    const adminApp = await appWith({
      erpNextInventoryReader: reader,
      principalResolver: principalOf(adminPrincipal()),
    });
    const admin = await adminApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(admin.statusCode).toBe(403);
    expect(admin.json()).toMatchObject({
      error: { message: dispenseUiCopy.adminCannotDispense },
    });

    const aiApp = await appWith({
      erpNextInventoryReader: reader,
      principalResolver: principalOf({
        id: "ai-1",
        roleAssignments: [],
        clinicMemberships: [
          { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
        ],
        clinicalQualifications: [],
      }),
    });
    const ai = await aiApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-ai" },
      payload: confirmation,
    });
    expect(ai.statusCode).toBe(403);
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("rejects unsigned and AI drafts", async () => {
    const unsigned = await (
      await appWith({
        prescriptionDraftRepository: prescriptionRepo(
          signedDraft({ status: "DRAFT" }),
        ),
      })
    ).inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(unsigned.statusCode).toBe(409);
    expect(unsigned.json()).toMatchObject({ error: { code: "NOT_SIGNED" } });

    const aiDraft = await (
      await appWith({
        prescriptionDraftRepository: prescriptionRepo(
          signedDraft({ status: "DRAFT_AI_GENERATED" }),
        ),
      })
    ).inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-ai-draft" },
      payload: confirmation,
    });
    expect(aiDraft.statusCode).toBe(409);
    expect(aiDraft.json()).toMatchObject({
      error: { code: "AI_DRAFT_NOT_SIGNED" },
    });
  });

  it("blocks expired stock and fails closed when audit cannot be written", async () => {
    const expired = await (
      await appWith({
        erpNextInventoryReader: inventoryReader(
          snapshot({
            batches: [
              {
                batchId: "batch-expired",
                batchNumber: "LOT-OLD",
                warehouseCode: "WH-A",
                locationCode: null,
                expiryDate: "2026-09-06",
                qualityStatus: "AVAILABLE",
                availableBaseQuantity: "30",
                baseStockUnit: "片",
              },
            ],
          }),
        ),
      })
    ).inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            selectedBatchId: "batch-expired",
            selectedExpiryDate: "2026-09-06",
          },
        ],
      },
    });
    expect(expired.statusCode).toBe(409);
    expect(expired.json()).toMatchObject({ error: { code: "BATCH_EXPIRED" } });

    const app = await appWith({
      clinicalRecordAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const failed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-audit" },
      payload: confirmation,
    });
    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toMatchObject({
      error: { code: "DISPENSE_AUDIT_FAILED" },
    });
  });

  it("replays the same idempotency key without a second stock-posting claim", async () => {
    const repo = new InMemoryDispenseVerificationRepository();
    const app = await appWith({ dispenseVerificationRepository: repo });
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({
      data: {
        replayed: true,
        stockMutated: false,
        verification: {
          id: first.json().data.verification.id,
          verificationKind: "SELF_DISPENSE_VERIFIED",
        },
      },
    });
  });

  it("stamps the unique mapping version and does not accept a mismatched ERP code", async () => {
    const reader = inventoryReader();
    const app = await appWith({ erpNextInventoryReader: reader });
    const matched = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(matched.statusCode).toBe(200);
    expect(matched.json().data.verification.lines[0]).toMatchObject({
      erpItemCode: "SYNTH-DRUG-A",
      mappingId: "map-synth-amox",
      mappingVersion: 1,
    });
    expect(reader.readBatchInventory).toHaveBeenCalledWith(
      expect.objectContaining({ erpItemCode: "SYNTH-DRUG-A" }),
    );

    const mismatchApp = await appWith({ erpNextInventoryReader: reader });
    const mismatched = await mismatchApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            erpItemCode: "PARACETAMOL",
          },
        ],
      },
    });
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json()).toMatchObject({
      error: { code: "DRUG_ERP_MAPPING_MISMATCH" },
    });
  });

  it("fails closed without an ACTIVE mapping and does not query ERP inventory", async () => {
    const { InMemoryClinicalDrugErpMappingRepository } =
      await import("../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js");
    const reader = inventoryReader();
    const app = await appWith({
      erpNextInventoryReader: reader,
      clinicalDrugErpMappingRepository:
        new InMemoryClinicalDrugErpMappingRepository(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED" },
    });
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("returns FEFO preview on GET after a unique mapping without requiring INVENTORY_STATUS_READ", async () => {
    const reader = inventoryReader();
    const app = await appWith({
      erpNextInventoryReader: reader,
      principalResolver: principalOf(nursePrincipal()),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.fefoPreview).toMatchObject({
      outcome: "READY",
      lines: [
        {
          lineId: "line-1",
          mappingOutcome: "UNIQUE",
          requestedQuantity: "10",
          requestedUnit: "片",
          recommendedIdentity: synthFefoIdentity,
          block: null,
        },
      ],
    });
    expect(
      response.json().data.fefoPreview.lines[0].preview.allocations[0],
    ).toMatchObject({
      batchId: "batch-safe",
      expiryDate: "2026-12-01",
      allocatedBaseQuantity: "10",
      availableBaseQuantity: "30",
    });
    expect(reader.readBatchInventory).toHaveBeenCalled();
  });

  it("re-reads ERP on POST without treating a changed TTL deadline as a changed FEFO allocation", async () => {
    const reader = inventoryReader();
    reader.readBatchInventory
      .mockResolvedValueOnce(
        snapshot({ validUntil: "2026-09-06T16:35:00.000Z" }),
      )
      .mockResolvedValueOnce(
        snapshot({ validUntil: "2026-09-06T16:35:00.128Z" }),
      );
    const app = await appWith({ erpNextInventoryReader: reader });

    const preview = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
    });
    expect(preview.statusCode).toBe(200);
    const recommendedIdentity =
      preview.json().data.fefoPreview.lines[0].recommendedIdentity;
    expect(recommendedIdentity.validUntil).toBe("2026-09-06T16:35:00.000Z");

    const verified = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            fefoAllocationIdentity: recommendedIdentity,
          },
        ],
      },
    });

    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({
      data: {
        verification: {
          stockPostingStatus: "NOT_POSTED",
          stockMutated: false,
        },
      },
    });
    expect(reader.readBatchInventory).toHaveBeenCalledTimes(2);
  });

  it("does not query ERP on GET when the catalog item is unmapped", async () => {
    const { InMemoryClinicalDrugErpMappingRepository } =
      await import("../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js");
    const reader = inventoryReader();
    const app = await appWith({
      erpNextInventoryReader: reader,
      clinicalDrugErpMappingRepository:
        new InMemoryClinicalDrugErpMappingRepository(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.fefoPreview.lines[0]).toMatchObject({
      mappingOutcome: "NOT_MAPPED",
      preview: null,
      block: { code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED" },
    });
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });
});
