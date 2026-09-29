import { describe, expect, it } from "vitest";
import type { ErpBatchInventorySnapshot } from "./inventory-batch-read-model.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "./prescription.js";
import {
  buildDispenseFefoPreview,
  dispenseUiCopy,
  dispenseVerificationEvidenceHash,
  evaluateDispenseReadiness,
  evaluateDispenseVerification,
  fefoAllocationIdentityFromPreview,
  type DispenseLineConfirmation,
  type DispenseVerificationInput,
} from "./dispensing.js";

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
      mappings: [
        { role: "DISPENSE", sourceUnit: "片", factorToBase: "1" },
        { role: "DISPENSE", sourceUnit: "板", factorToBase: "10" },
      ],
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

function confirmation(
  overrides: Partial<DispenseLineConfirmation> = {},
): DispenseVerificationInput {
  const fefo = buildDispenseFefoPreview({
    snapshot: snapshot(),
    requestedQuantity: "10",
    requestedUnit: "片",
    evaluatedAt: "2026-09-06T16:30:00.000Z",
    asOfDate: "2026-09-07",
  });
  const identity = fefoAllocationIdentityFromPreview(fefo);
  if (!identity) throw new Error("expected unique FEFO identity");
  return {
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
        fefoAllocationIdentity: identity,
        scannedBarcode: "SYNTH-DRUG-A",
        barcodeScanProof: "domain-test-proof",
        ...overrides,
      },
    ],
  };
}

function fefoMap(modelSnapshot = snapshot()) {
  const fefo = buildDispenseFefoPreview({
    snapshot: modelSnapshot,
    requestedQuantity: "10",
    requestedUnit: "片",
    evaluatedAt: "2026-09-06T16:30:00.000Z",
    asOfDate: "2026-09-07",
  });
  return new Map([["line-1", fefo]]);
}

describe("dispense verification gate", () => {
  it("binds the audit digest to immutable structured line evidence", () => {
    const base = {
      id: "verify-1",
      encounterId: "encounter-7",
      patientId: "patient-7",
      prescriptionDraftId: "rx-1",
      prescriptionVersion: 2,
      verificationKind: "SELF_DISPENSE_VERIFIED" as const,
      actorId: "doctor-1",
      actorRole: "DOCTOR" as const,
      lines: confirmation().lines,
      payloadHash: "a".repeat(64),
      stockPostingStatus: "NOT_POSTED" as const,
      stockMutated: false,
      verifiedAt: "2026-09-06T16:30:00.000Z",
    };
    const original = dispenseVerificationEvidenceHash(base);
    expect(
      dispenseVerificationEvidenceHash({
        ...base,
        lines: [{ ...base.lines[0]!, scannedBarcode: "OTHER" }],
      }),
    ).not.toBe(original);
    expect(
      dispenseVerificationEvidenceHash({
        ...base,
        stockPostingStatus: "POSTED",
      }),
    ).toBe(original);
  });
  it("keeps unsigned, AI, and declined prescriptions closed", () => {
    expect(
      evaluateDispenseReadiness({ draft: signedDraft({ status: "DRAFT" }) }),
    ).toMatchObject({
      allowed: false,
      code: "NOT_SIGNED",
      message: dispenseUiCopy.unsignedCannotDispense,
    });
    expect(
      evaluateDispenseReadiness({
        draft: signedDraft({ status: "DRAFT_AI_GENERATED" }),
      }),
    ).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: dispenseUiCopy.aiDraftCannotDispense,
    });
    expect(
      evaluateDispenseReadiness({
        draft: signedDraft({ status: "DECLINED" }),
      }),
    ).toMatchObject({
      allowed: false,
      code: "ALREADY_DECLINED",
    });
  });

  it("allows a signed prescription only after explicit second verification", () => {
    expect(evaluateDispenseReadiness({ draft: signedDraft() })).toMatchObject({
      allowed: true,
      code: "READY_TO_VERIFY",
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation(),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: true, code: "READY_TO_VERIFY" });
  });

  it("blocks expired, quarantined, recalled, and insufficient batches", () => {
    const expired = snapshot({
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
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          selectedBatchId: "batch-expired",
          selectedExpiryDate: "2026-09-06",
        }),
        fefoByLineId: fefoMap(expired),
      }),
    ).toMatchObject({ allowed: false, code: "BATCH_EXPIRED" });

    const quarantined = snapshot({
      batches: [
        {
          ...snapshot().batches[0]!,
          batchId: "batch-q",
          qualityStatus: "QUARANTINED",
        },
      ],
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({ selectedBatchId: "batch-q" }),
        fefoByLineId: fefoMap(quarantined),
      }),
    ).toMatchObject({ allowed: false, code: "BATCH_QUARANTINED" });

    const recalled = snapshot({
      batches: [
        {
          ...snapshot().batches[0]!,
          batchId: "batch-r",
          qualityStatus: "RECALLED",
        },
      ],
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({ selectedBatchId: "batch-r" }),
        fefoByLineId: fefoMap(recalled),
      }),
    ).toMatchObject({ allowed: false, code: "BATCH_RECALLED" });

    const short = snapshot({
      batches: [
        {
          ...snapshot().batches[0]!,
          availableBaseQuantity: "2",
        },
      ],
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({ actualBaseQuantity: "10" }),
        fefoByLineId: fefoMap(short),
      }),
    ).toMatchObject({ allowed: false, code: "INSUFFICIENT_ELIGIBLE_STOCK" });
  });

  it("rejects patient or line mismatches and quantity that is not the FEFO allocation", () => {
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation(),
        fefoByLineId: fefoMap(),
        ...{
          confirmation: {
            ...confirmation(),
            confirmedPatientId: "other-patient",
          },
        },
      }),
    ).toMatchObject({ allowed: false, code: "PATIENT_MISMATCH" });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({ drugCode: "OTHER" }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: false, code: "LINE_IDENTITY_MISMATCH" });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({ actualBaseQuantity: "9" }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: false, code: "QUANTITY_MISMATCH" });
  });

  it("rejects a stale FEFO snapshot identity even when batch fields still match", () => {
    const current = confirmation();
    const identity = current.lines[0]!.fefoAllocationIdentity;
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          fefoAllocationIdentity: {
            ...identity,
            sourceVersion: "erp-synthetic-v0",
          },
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: false, code: "FEFO_SNAPSHOT_STALE" });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          fefoAllocationIdentity: {
            ...identity,
            warehouseCode: "WH-OTHER",
          },
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: false, code: "FEFO_ALLOCATION_MISMATCH" });
  });

  it("accepts a fresh live FEFO allocation when only the submitted TTL deadline differs", () => {
    const current = confirmation();
    const identity = current.lines[0]!.fefoAllocationIdentity;

    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          fefoAllocationIdentity: {
            ...identity,
            validUntil: "2026-09-06T16:34:59.900Z",
          },
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({ allowed: true, code: "READY_TO_VERIFY" });
  });

  it("still fail-closes when live FEFO business identity fields differ", () => {
    const identity = confirmation().lines[0]!.fefoAllocationIdentity;
    const mismatches: Array<Partial<typeof identity>> = [
      { asOfDate: "2026-09-08" },
      { batchId: "batch-other" },
      { batchNumber: "LOT-OTHER" },
      { expiryDate: "2026-11-01" },
      { allocatedBaseQuantity: "9" },
      { baseStockUnit: "盒" },
      { conversionTableVersion: "synthetic-uom-v0" },
    ];

    for (const patch of mismatches) {
      expect(
        evaluateDispenseVerification({
          draft: signedDraft(),
          confirmation: confirmation({
            fefoAllocationIdentity: {
              ...identity,
              ...patch,
            },
          }),
          fefoByLineId: fefoMap(),
        }),
      ).toMatchObject({ allowed: false, code: "FEFO_ALLOCATION_MISMATCH" });
    }
  });

  it("blocks dispense verification when barcode is mismatched or ambiguous", () => {
    // 1. Explicit MISMATCH status
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          barcodeVerificationStatus: "MISMATCH",
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({
      allowed: false,
      code: "BARCODE_MISMATCH",
      message: dispenseUiCopy.barcodeMismatch,
    });

    // 2. Explicit AMBIGUOUS status
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          barcodeVerificationStatus: "AMBIGUOUS",
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({
      allowed: false,
      code: "AMBIGUOUS_BARCODE",
      message: dispenseUiCopy.barcodeAmbiguous,
    });

    // 3. Scanned barcode does not match drug identity
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          scannedBarcode: "WRONG-BARCODE-999",
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({
      allowed: false,
      code: "BARCODE_MISMATCH",
      message: dispenseUiCopy.barcodeMismatch,
    });

    // 4. Correctly matched barcode succeeds
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          scannedBarcode: "SYNTH-DRUG-A",
          barcodeVerificationStatus: "MATCHED",
        }),
        fefoByLineId: fefoMap(),
      }),
    ).toMatchObject({
      allowed: true,
      code: "READY_TO_VERIFY",
    });
  });

  it("blocks quarantined and recalled batches from FEFO dispensing", () => {
    // Quarantined batch in exclusion
    const quarantinedSnapshot = snapshot({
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
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          selectedBatchId: "batch-quarantined",
        }),
        fefoByLineId: fefoMap(quarantinedSnapshot),
      }),
    ).toMatchObject({
      allowed: false,
      code: "BATCH_QUARANTINED",
      message: dispenseUiCopy.batchQuarantined,
    });

    // Recalled batch in exclusion
    const recalledSnapshot = snapshot({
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
    });
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          selectedBatchId: "batch-recalled",
        }),
        fefoByLineId: fefoMap(recalledSnapshot),
      }),
    ).toMatchObject({
      allowed: false,
      code: "BATCH_RECALLED",
      message: dispenseUiCopy.batchRecalled,
    });
  });

  it("blocks selecting a batch that is not the earliest FEFO recommendation", () => {
    // Two batches: earlier batch (batch-early expires 2026-10-01) and later batch (batch-late expires 2026-12-01)
    const multiSnapshot = snapshot({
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
    });

    // If caller attempts to bypass FEFO and select the later batch:
    expect(
      evaluateDispenseVerification({
        draft: signedDraft(),
        confirmation: confirmation({
          selectedBatchId: "batch-late",
          selectedExpiryDate: "2026-12-01",
        }),
        fefoByLineId: fefoMap(multiSnapshot),
      }),
    ).toMatchObject({
      allowed: false,
      code: "BATCH_NOT_IN_FEFO_RECOMMENDATION",
      message: dispenseUiCopy.batchNotRecommended,
    });
  });
});
