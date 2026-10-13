import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryDispenseVerificationRepository } from "../adapters/dispensing/in-memory-dispense-verification-repository.js";
import { seededSynthDrugErpMapping } from "../adapters/construction/in-memory-clinical-drug-erp-mapping-repository.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import {
  dispenseUiCopy,
  dispenseVerificationEvidenceHash,
} from "../domain/dispensing.js";
import { createDispenseBarcodeScanProof } from "./dispensing.js";
import { DispenseVerificationOutcomeUnknownError } from "../ports/dispense-verification-repository.js";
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
import { todayBoardRouteFixture } from "../testing/today-board-route-fixture.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "dispense-1",
};

function previewHeaders(): Record<string, string> {
  return {
    "x-tenant-id": headers["x-tenant-id"],
    "x-clinic-id": headers["x-clinic-id"],
  };
}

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

function scanProofFor(barcode: string, actorId = "doctor-1") {
  return createDispenseBarcodeScanProof(
    "test-audit-key",
    {
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      actorId,
      encounterId: "encounter-7",
      prescriptionId: "rx-1",
      prescriptionVersion: 2,
      lineId: "line-1",
      barcode,
    },
    Date.parse("2026-09-06T16:30:00.000Z"),
  );
}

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
      barcodeScanProof: scanProofFor("SYNTH-DRUG-A"),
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
  it.each(["version", "baseStockUnit"] as const)(
    "blocks preview and confirmation when ERP %s drifts from the confirmed mapping",
    async (field) => {
      const s = snapshot();
      s.unitConversionTable[field] =
        field === "version" ? "changed-uom-content" : "盒";
      const repository = new InMemoryDispenseVerificationRepository();
      const app = await appWith({
        erpNextInventoryReader: inventoryReader(s),
        dispenseVerificationRepository: repository,
      });
      const preview = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-7/dispense-verification",
        headers: previewHeaders(),
      });
      expect(preview.statusCode).toBe(200);
      expect(preview.json().data.fefoPreview).toMatchObject({
        outcome: "NOT_READY",
        lines: [
          {
            recommendedIdentity: null,
            block: { code: "DRUG_ERP_UNIT_BASIS_MISMATCH" },
          },
        ],
      });
      const confirmed = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/dispense-verification",
        headers,
        payload: confirmation,
      });
      expect(confirmed.statusCode).toBe(409);
      expect(confirmed.json()).toMatchObject({
        error: { code: "DRUG_ERP_UNIT_BASIS_MISMATCH" },
      });
    },
  );
  it("closes the signed prescription pending task through verification API", async () => {
    const board = todayBoardRouteFixture(new Date("2026-09-07T00:30:00.000Z"));
    const repo = prescriptionRepo(signedDraft());
    repo.signDraft = vi.fn().mockResolvedValue(signedDraft());
    const app = await appWith({
      ...board.options,
      prescriptionDraftRepository: repo,
      now: () => new Date("2026-09-07T00:30:00.000Z"),
    });
    const signed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/prescription-sign",
      headers: { ...headers, "idempotency-key": "rx-existing-sign-replay" },
      payload: {},
    });
    expect(signed.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-07")).dispensePending).toBe(1);
    const verified = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(verified.statusCode).toBe(200);
    expect((await board.counts(app, "2026-09-07")).dispensePending).toBe(0);
  });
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
    expect(records[1]).toMatchObject({
      resourceId: response.json().data.verification.id,
      protectedSnapshotHash: dispenseVerificationEvidenceHash(
        response.json().data.verification,
      ),
    });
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
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            barcodeScanProof: scanProofFor("SYNTH-DRUG-A", "nurse-1"),
          },
        ],
      },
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

  it("rolls back verification when the terminal success audit write fails", async () => {
    const repo = new InMemoryDispenseVerificationRepository();
    const app = await appWith({
      dispenseVerificationRepository: repo,
      clinicalRecordAuditRepository: {
        append: vi.fn(async (event) => {
          if (event.outcome === "SUCCEEDED")
            throw new Error("terminal audit unavailable");
        }),
      },
    });
    const failed = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "terminal-audit-fails" },
      payload: confirmation,
    });
    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toMatchObject({
      error: { code: "DISPENSE_AUDIT_FAILED" },
    });
    expect(
      await repo.findByEncounter({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        encounterId: "encounter-7",
        patientId: "patient-7",
      }),
    ).toBeUndefined();
    expect(
      await repo.findByIdempotencyKey({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        idempotencyKey: "terminal-audit-fails",
      }),
    ).toBeUndefined();
  });

  it("does not return FEFO patient data or scan proof when read audit fails", async () => {
    const app = await appWith({
      clinicalRecordAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const preview = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
    });
    expect(preview.statusCode).toBe(503);
    expect(preview.json()).toMatchObject({
      error: { code: "DISPENSE_AUDIT_FAILED" },
    });
    expect(preview.json().data).toBeUndefined();

    const scan = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: { rawBarcode: "SYNTH-DRUG-A", lineId: "line-1" },
    });
    expect(scan.statusCode).toBe(503);
    expect(scan.json()).toMatchObject({
      error: { code: "DISPENSE_AUDIT_FAILED" },
    });
    expect(scan.json().data).toBeUndefined();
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
    const otherActor = await (
      await appWith({
        dispenseVerificationRepository: repo,
        principalResolver: principalOf(nursePrincipal()),
      })
    ).inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: confirmation,
    });
    expect(otherActor.statusCode).toBe(409);
    expect(otherActor.json()).toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSE" },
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
      headers: previewHeaders(),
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
      headers: previewHeaders(),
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
      headers: previewHeaders(),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.fefoPreview.lines[0]).toMatchObject({
      mappingOutcome: "NOT_MAPPED",
      preview: null,
      block: { code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED" },
    });
    expect(reader.readBatchInventory).not.toHaveBeenCalled();
  });

  it("blocks dispense verification when barcode is mismatched or ambiguous", async () => {
    const reader = inventoryReader();
    const app = await appWith({ erpNextInventoryReader: reader });

    // 1. Mismatched barcode
    const mismatched = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers,
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            scannedBarcode: "WRONG-BARCODE-999",
            barcodeScanProof: scanProofFor("WRONG-BARCODE-999"),
          },
        ],
      },
    });
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json()).toMatchObject({
      error: { code: "BARCODE_MISMATCH" },
    });

    // 2. Ambiguous barcode status
    const ambiguous = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-ambig" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            barcodeVerificationStatus: "AMBIGUOUS",
          },
        ],
      },
    });
    expect(ambiguous.statusCode).toBe(409);
    expect(ambiguous.json()).toMatchObject({
      error: { code: "AMBIGUOUS_BARCODE" },
    });
  });

  it("accepts dispense verification with matched barcode and persists barcode verification evidence", async () => {
    const reader = inventoryReader();
    const app = await appWith({ erpNextInventoryReader: reader });

    const verified = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-barcode-matched" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            scannedBarcode: "SYNTH-DRUG-A",
            barcodeVerificationStatus: "MATCHED",
          },
        ],
      },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data.verification.lines[0]).toMatchObject({
      scannedBarcode: "SYNTH-DRUG-A",
      barcodeVerificationStatus: "MATCHED",
    });
  });

  it("verifies barcode via dedicated POST /v1/encounters/:encounterId/dispense-barcode-scan endpoint", async () => {
    const app = await appWith();

    // 1. Line-specific match
    const matchedLine = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: {
        rawBarcode: "SYNTH-DRUG-A",
        lineId: "line-1",
      },
    });
    expect(matchedLine.statusCode).toBe(200);
    expect(matchedLine.json().data).toMatchObject({
      lineId: "line-1",
      scannedBarcode: "SYNTH-DRUG-A",
      outcome: "MATCHED",
      drugCode: "SYNTH-DRUG-A",
    });
    expect(matchedLine.json().data.scanProof).toMatch(/^\d{13}\.[a-f0-9]{64}$/);

    // 2. Line-specific mismatch
    const mismatchedLine = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: {
        rawBarcode: "WRONG-CODE",
        lineId: "line-1",
      },
    });
    expect(mismatchedLine.statusCode).toBe(409);
    expect(mismatchedLine.json()).toMatchObject({
      error: { code: "BARCODE_MISMATCH" },
    });

    // 3. Scan without lineId - unique match
    const overallMatch = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: {
        rawBarcode: "SYNTH-DRUG-A",
      },
    });
    expect(overallMatch.statusCode).toBe(200);
    expect(overallMatch.json().data).toMatchObject({
      scannedBarcode: "SYNTH-DRUG-A",
      outcome: "MATCHED",
      candidates: [{ lineId: "line-1", drugCode: "SYNTH-DRUG-A" }],
    });

    // 4. Scan without lineId - unrecognized
    const unrecognized = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: {
        rawBarcode: "COMPLETELY-UNKNOWN",
      },
    });
    expect(unrecognized.statusCode).toBe(409);
    expect(unrecognized.json()).toMatchObject({
      error: { code: "BARCODE_MISMATCH" },
    });

    // 5. Calling barcode scan on an unsigned prescription
    const unsignedApp = await appWith({
      prescriptionDraftRepository: prescriptionRepo(
        signedDraft({ status: "DRAFT" }),
      ),
    });
    const unsignedScan = await unsignedApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: { rawBarcode: "SYNTH-DRUG-A" },
    });
    expect(unsignedScan.statusCode).toBe(409);
    expect(unsignedScan.json().error.code).toBe("NOT_SIGNED");

    // 6. Clinic admin is forbidden
    const adminApp = await appWith({
      principalResolver: principalOf(adminPrincipal()),
    });
    const adminScan = await adminApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: { rawBarcode: "SYNTH-DRUG-A" },
    });
    expect(adminScan.statusCode).toBe(403);
  });

  it("blocks quarantined and recalled batches from FEFO dispensing", async () => {
    // 1. Quarantined batch
    const quarantinedReader = inventoryReader(
      snapshot({
        batches: [
          {
            batchId: "batch-quarantined",
            batchNumber: "LOT-Q",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-12-01",
            qualityStatus: "QUARANTINED",
            availableBaseQuantity: "30",
            baseStockUnit: "片",
          },
        ],
      }),
    );
    const quarantinedApp = await appWith({
      erpNextInventoryReader: quarantinedReader,
    });
    const quarantinedRes = await quarantinedApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-quarantine" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            selectedBatchId: "batch-quarantined",
          },
        ],
      },
    });
    expect(quarantinedRes.statusCode).toBe(409);
    expect(quarantinedRes.json().error.code).toBe("BATCH_QUARANTINED");

    // 2. Recalled batch
    const recalledReader = inventoryReader(
      snapshot({
        batches: [
          {
            batchId: "batch-recalled",
            batchNumber: "LOT-R",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-12-01",
            qualityStatus: "RECALLED",
            availableBaseQuantity: "30",
            baseStockUnit: "片",
          },
        ],
      }),
    );
    const recalledApp = await appWith({
      erpNextInventoryReader: recalledReader,
    });
    const recalledRes = await recalledApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-recalled" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            selectedBatchId: "batch-recalled",
          },
        ],
      },
    });
    expect(recalledRes.statusCode).toBe(409);
    expect(recalledRes.json().error.code).toBe("BATCH_RECALLED");
  });

  it("blocks caller from bypassing earliest FEFO recommendation with 409", async () => {
    // Multi-batch inventory: batch-early (2026-10-01) and batch-late (2026-12-01)
    const multiReader = inventoryReader(
      snapshot({
        batches: [
          {
            batchId: "batch-early",
            batchNumber: "LOT-EARLY",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-10-01",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "30",
            baseStockUnit: "片",
          },
          {
            batchId: "batch-late",
            batchNumber: "LOT-LATE",
            warehouseCode: "WH-A",
            locationCode: null,
            expiryDate: "2026-12-01",
            qualityStatus: "AVAILABLE",
            availableBaseQuantity: "30",
            baseStockUnit: "片",
          },
        ],
      }),
    );
    const app = await appWith({ erpNextInventoryReader: multiReader });

    // Caller attempts to select batch-late instead of batch-early
    const bypassRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "dispense-fefo-bypass" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            selectedBatchId: "batch-late",
            selectedExpiryDate: "2026-12-01",
          },
        ],
      },
    });
    expect(bypassRes.statusCode).toBe(409);
    expect(bypassRes.json().error.code).toBe(
      "BATCH_NOT_IN_FEFO_RECOMMENDATION",
    );
  });

  it("requires a barcode and rejects forged MATCHED status or partial code", async () => {
    const app = await appWith();
    const noScan = structuredClone(confirmation);
    delete (noScan.lines[0] as { scannedBarcode?: string }).scannedBarcode;
    const missing = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "no-scan" },
      payload: noScan,
    });
    expect(missing.statusCode).toBe(400);

    const forged = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "forged-scan" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            scannedBarcode: "WRONG-CODE",
            barcodeScanProof: scanProofFor("WRONG-CODE"),
            barcodeVerificationStatus: "MATCHED",
          },
        ],
      },
    });
    expect(forged.statusCode).toBe(409);
    expect(forged.json()).toMatchObject({
      error: { code: "BARCODE_MISMATCH" },
    });

    for (const rawBarcode of ["SYNTH", "SYNTH-DRUG-A-EXTRA", "阿莫西林"]) {
      const scan = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-7/dispense-barcode-scan",
        headers,
        payload: { rawBarcode, lineId: "line-1" },
      });
      expect(scan.statusCode).toBe(409);
      expect(scan.json()).toMatchObject({
        error: { code: "BARCODE_MISMATCH" },
      });
    }
  });

  it("binds a scan proof to the actor, signed version, line and barcode", async () => {
    const app = await appWith();
    const scanned = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: { rawBarcode: "SYNTH-DRUG-A", lineId: "line-1" },
    });
    expect(scanned.statusCode).toBe(200);
    const accepted = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "real-scan-proof" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            barcodeScanProof: scanned.json().data.scanProof,
          },
        ],
      },
    });
    expect(accepted.statusCode).toBe(200);

    const nurseApp = await appWith({
      principalResolver: principalOf(nursePrincipal()),
    });
    const wrongActor = await nurseApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "wrong-actor-proof" },
      payload: {
        ...confirmation,
        lines: [
          {
            ...confirmation.lines[0],
            barcodeScanProof: scanned.json().data.scanProof,
          },
        ],
      },
    });
    expect(wrongActor.statusCode).toBe(409);
    expect(wrongActor.json()).toMatchObject({
      error: { code: "BARCODE_SCAN_REQUIRED" },
    });
  });

  it("reconciles a lost commit acknowledgement under the original key", async () => {
    const repo = new InMemoryDispenseVerificationRepository();
    const records: ClinicalRecordAuditInput[] = [];
    const save = repo.saveWithAudit.bind(repo);
    vi.spyOn(repo, "saveWithAudit").mockImplementation(async (...args) => {
      await save(...args);
      throw new DispenseVerificationOutcomeUnknownError();
    });
    const app = await appWith({
      dispenseVerificationRepository: repo,
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "lost-commit-ack" },
      payload: confirmation,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.replayed).toBe(true);
    expect(records.map((item) => item.action)).toEqual([
      "DISPENSE_VERIFY",
      "DISPENSE_VERIFY",
      "DISPENSE_VERIFICATION_READ",
    ]);
    expect(
      await repo.findByIdempotencyKey({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        idempotencyKey: "lost-commit-ack",
      }),
    ).toBeDefined();
  });

  it("blocks a barcode that identifies multiple prescription lines", async () => {
    const app = await appWith({
      prescriptionDraftRepository: prescriptionRepo(
        signedDraft({
          lines: [line, { ...line, lineId: "line-2", drugCode: "OTHER-DRUG" }],
        }),
      ),
    });
    const scan = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-barcode-scan",
      headers,
      payload: { rawBarcode: "SYNTH-DRUG-A", lineId: "line-1" },
    });
    expect(scan.statusCode).toBe(409);
    expect(scan.json()).toMatchObject({ error: { code: "AMBIGUOUS_BARCODE" } });
  });

  it("reconciles only the same actor, encounter, and original key", async () => {
    const repo = new InMemoryDispenseVerificationRepository();
    const records: ClinicalRecordAuditInput[] = [];
    const app = await appWith({
      dispenseVerificationRepository: repo,
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const saved = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "original-key" },
      payload: confirmation,
    });
    expect(saved.statusCode).toBe(200);
    const savedId = saved.json().data.verification.id as string;

    const otherKey = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "different-key" },
    });
    expect(otherKey.statusCode).toBe(200);
    expect(otherKey.json().data.operationReconciliationStatus).toBe(
      "UNRESOLVED",
    );
    expect(otherKey.json().data.verification).toBeNull();
    expect(JSON.stringify(otherKey.json())).not.toContain(savedId);

    const sameKey = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "original-key" },
    });
    expect(sameKey.statusCode).toBe(200);
    expect(sameKey.json().data.operationReconciliationStatus).toBe("CONFIRMED");
    expect(sameKey.json().data.verification.id).toBe(savedId);
    expect(sameKey.json().data.verification.actorId).toBe("doctor-1");

    const nurseApp = await appWith({
      dispenseVerificationRepository: repo,
      principalResolver: principalOf(nursePrincipal()),
      clinicalRecordAuditRepository: auditRepo(records),
    });
    const otherActor = await nurseApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "original-key" },
    });
    expect(otherActor.statusCode).toBe(409);
    expect(otherActor.json()).toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSE" },
    });
    expect(otherActor.json().data).toBeUndefined();
    expect(JSON.stringify(otherActor.json())).not.toContain(savedId);
    expect(records.at(-1)).toMatchObject({
      action: "DISPENSE_VERIFICATION_READ",
      outcome: "FAILED",
      failureCode: "IDEMPOTENCY_KEY_REUSE",
      idempotencyKey: "original-key",
      actorId: "nurse-1",
    });
    expect(records.at(-1)?.resourceId).toBeUndefined();
  });

  it("returns no verification body when keyed reconciliation audit fails", async () => {
    const repo = new InMemoryDispenseVerificationRepository();
    const writer = await appWith({ dispenseVerificationRepository: repo });
    const saved = await writer.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "audit-read-key" },
      payload: confirmation,
    });
    const savedId = saved.json().data.verification.id as string;
    const reader = await appWith({
      dispenseVerificationRepository: repo,
      clinicalRecordAuditRepository: {
        append: vi.fn().mockRejectedValue(new Error("audit down")),
      },
    });
    const response = await reader.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/dispense-verification",
      headers: { ...headers, "idempotency-key": "audit-read-key" },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DISPENSE_AUDIT_FAILED" },
    });
    expect(response.json().data).toBeUndefined();
    expect(JSON.stringify(response.json())).not.toContain(savedId);
  });
});
