import { describe, expect, it } from "vitest";
import type { DispenseVerificationRecord } from "./dispensing.js";
import type { ErpBatchInventorySnapshot } from "./inventory-batch-read-model.js";
import {
  assembleDispenseLabelOrThrow,
  dispenseLabelCopy,
  evaluateDispenseLabelGate,
  renderDispenseLabelHtml,
} from "./dispense-label.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "./prescription.js";
import type { StockPostingRecord } from "./stock-posting.js";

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

const verification: DispenseVerificationRecord = {
  id: "verify-1",
  encounterId: "encounter-7",
  patientId: "patient-7",
  prescriptionDraftId: "rx-1",
  prescriptionVersion: 2,
  verificationKind: "SELF_DISPENSE_VERIFIED",
  actorId: "doctor-1",
  actorRole: "DOCTOR",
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
  payloadHash: "abc",
  stockPostingStatus: "POSTED",
  stockMutated: true,
  verifiedAt: "2026-09-07T00:10:00.000Z",
};

function posting(
  overrides: Partial<StockPostingRecord> = {},
): StockPostingRecord {
  return {
    id: "post-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    verificationId: "verify-1",
    operation: "DEDUCT",
    postingKind: "FULL",
    actorId: "doctor-1",
    actorRole: "DOCTOR",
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
    payloadHash: "post",
    status: "POSTED",
    stockMutated: true,
    sourceEventId: "stock:1",
    mappingVersion: "aci0127-stock-posting-v1",
    fhirMedicationDispenseId: "md-1",
    createdAt: "2026-09-07T00:20:00.000Z",
    updatedAt: "2026-09-07T00:20:00.000Z",
    ...overrides,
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
        availableBaseQuantity: "20",
        baseStockUnit: "片",
      },
    ],
    ...overrides,
  };
}

function readyInput(
  overrides: Partial<Parameters<typeof evaluateDispenseLabelGate>[0]> = {},
) {
  return {
    draft: signedDraft(),
    verification,
    postings: [posting()],
    snapshots: [snapshot()],
    clinic: { displayName: "合成诊所", timezone: "Asia/Shanghai" },
    patient: { displayName: "张三", gender: "male" as const, ageYears: 36 },
    asOfDate: "2026-09-06",
    ...overrides,
  };
}

describe("dispense label assembly", () => {
  it("refuses unsigned, unverified, or unposted prescriptions", () => {
    expect(
      evaluateDispenseLabelGate(
        readyInput({ draft: signedDraft({ status: "DRAFT" }) }),
      ),
    ).toMatchObject({ allowed: false, code: "NOT_SIGNED" });
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          draft: signedDraft({
            status: "DRAFT_AI_GENERATED",
            signedAt: undefined,
            medicationRequestIds: undefined,
          }),
        }),
      ),
    ).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: dispenseLabelCopy.aiDraftCannotPrint,
    });
    expect(
      evaluateDispenseLabelGate(
        readyInput({ verification: undefined, postings: [] }),
      ),
    ).toMatchObject({ allowed: false, code: "NOT_VERIFIED" });
    expect(
      evaluateDispenseLabelGate(readyInput({ postings: [] })),
    ).toMatchObject({ allowed: false, code: "NOT_POSTED" });
  });

  it("blocks expired, quarantined, recalled, returned, and unknown stock", () => {
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          snapshots: [
            snapshot({
              batches: [
                {
                  batchId: "batch-safe",
                  batchNumber: "LOT-SAFE",
                  warehouseCode: "WH-A",
                  locationCode: null,
                  expiryDate: "2026-08-01",
                  qualityStatus: "AVAILABLE",
                  availableBaseQuantity: "20",
                  baseStockUnit: "片",
                },
              ],
            }),
          ],
        }),
      ),
    ).toMatchObject({ allowed: false, code: "BATCH_EXPIRED" });
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          snapshots: [
            snapshot({
              batches: [
                {
                  batchId: "batch-safe",
                  batchNumber: "LOT-SAFE",
                  warehouseCode: "WH-A",
                  locationCode: null,
                  expiryDate: "2026-12-01",
                  qualityStatus: "QUARANTINED",
                  availableBaseQuantity: "20",
                  baseStockUnit: "片",
                },
              ],
            }),
          ],
        }),
      ),
    ).toMatchObject({ allowed: false, code: "BATCH_QUARANTINED" });
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          snapshots: [
            snapshot({
              batches: [
                {
                  batchId: "batch-safe",
                  batchNumber: "LOT-SAFE",
                  warehouseCode: "WH-A",
                  locationCode: null,
                  expiryDate: "2026-12-01",
                  qualityStatus: "RECALLED",
                  availableBaseQuantity: "20",
                  baseStockUnit: "片",
                },
              ],
            }),
          ],
        }),
      ),
    ).toMatchObject({ allowed: false, code: "BATCH_RECALLED" });
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          postings: [
            posting(),
            posting({
              id: "ret-1",
              operation: "RETURN",
              postingKind: undefined,
              status: "RETURNED",
              relatedPostingId: "post-1",
            }),
          ],
        }),
      ),
    ).toMatchObject({ allowed: false, code: "NOTHING_DISPENSED" });
    expect(
      evaluateDispenseLabelGate(
        readyInput({
          postings: [posting({ status: "PENDING_RECONCILIATION" })],
        }),
      ),
    ).toMatchObject({ allowed: false, code: "PENDING_RECONCILIATION" });
  });

  it("assembles a derived label without inventing missing clinic identity", () => {
    expect(
      evaluateDispenseLabelGate(readyInput({ clinic: { displayName: "" } })),
    ).toMatchObject({
      allowed: false,
      code: "MISSING_REQUIRED_PRINT_FIELD",
    });
    const document = assembleDispenseLabelOrThrow(readyInput());
    expect(document.documentKind).toBe("DISPENSE_MEDICATION_LABEL");
    expect(document.fieldListVersion).toBe("d05-dispense-label-v1");
    expect(document.lines[0]?.batchNumber).toBe("LOT-SAFE");
    expect(document.lines[0]?.quantityDispensed).toBe("10");
    expect(document.cautionBanner).toBe(dispenseLabelCopy.cautionBanner);
    expect(renderDispenseLabelHtml(document)).toContain("合成阿莫西林");
    expect(renderDispenseLabelHtml(document)).toContain("LOT-SAFE");
  });
});
