import { describe, expect, it } from "vitest";
import type { DispenseVerificationRecord } from "./dispensing.js";
import {
  buildStockLedger,
  evaluateStockPosting,
  type StockPostingRecord,
} from "./stock-posting.js";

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
      fefoAllocationIdentity: synthFefoIdentity,
    },
  ],
  payloadHash: "abc",
  stockPostingStatus: "NOT_POSTED",
  stockMutated: false,
  verifiedAt: "2026-09-07T00:10:00.000Z",
};

const deductLine = {
  lineId: "line-1",
  erpItemCode: "SYNTH-DRUG-A",
  selectedBatchId: "batch-safe",
  selectedExpiryDate: "2026-12-01",
  actualBaseQuantity: "10",
  fefoAllocationIdentity: synthFefoIdentity,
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
    lines: [deductLine],
    payloadHash: "post",
    status: "POSTED",
    stockMutated: true,
    sourceEventId: "stock:1",
    mappingVersion: "aci0127-stock-posting-v1",
    createdAt: "2026-09-07T00:20:00.000Z",
    updatedAt: "2026-09-07T00:20:00.000Z",
    ...overrides,
  };
}

describe("stock posting state machine", () => {
  it("refuses posting without verification", () => {
    expect(
      evaluateStockPosting({
        command: {
          operation: "DEDUCT",
          postingKind: "FULL",
          lines: [deductLine],
          acknowledged: true,
        },
      }),
    ).toMatchObject({ allowed: false, code: "NOT_VERIFIED" });
  });

  it("allows a full deduct of remaining verified quantity", () => {
    expect(
      evaluateStockPosting({
        verification,
        command: {
          operation: "DEDUCT",
          postingKind: "FULL",
          lines: [deductLine],
          acknowledged: true,
        },
      }),
    ).toMatchObject({ allowed: true, code: "READY_TO_POST" });
  });

  it("allows a partial deduct and then remaining cancel", () => {
    const partial = posting({
      id: "post-partial",
      postingKind: "PARTIAL",
      status: "PARTIALLY_DISPENSED",
      reasonCode: "PARTIAL_SUPPLY",
      lines: [
        {
          ...deductLine,
          actualBaseQuantity: "4",
          fefoAllocationIdentity: {
            ...synthFefoIdentity,
            allocatedBaseQuantity: "4",
          },
        },
      ],
    });
    expect(
      evaluateStockPosting({
        verification,
        postings: [partial],
        command: {
          operation: "DEDUCT",
          postingKind: "PARTIAL",
          lines: [
            {
              ...deductLine,
              actualBaseQuantity: "6",
              fefoAllocationIdentity: {
                ...synthFefoIdentity,
                allocatedBaseQuantity: "6",
              },
            },
          ],
          reasonCode: "PARTIAL_SUPPLY",
          acknowledged: true,
        },
      }).allowed,
    ).toBe(true);
    expect(
      evaluateStockPosting({
        verification,
        postings: [partial],
        command: {
          operation: "CANCEL_REMAINDER",
          lines: [{ ...deductLine, actualBaseQuantity: "6" }],
          reasonCode: "PATIENT_UNAVAILABLE",
          acknowledged: true,
        },
      }).allowed,
    ).toBe(true);
  });

  it("allows return only against a successful deduct", () => {
    const deducted = posting();
    expect(
      evaluateStockPosting({
        verification,
        postings: [deducted],
        command: {
          operation: "RETURN",
          relatedPostingId: "post-1",
          lines: [deductLine],
          reasonCode: "DISPENSE_ERROR",
          acknowledged: true,
        },
      }).allowed,
    ).toBe(true);
    expect(
      evaluateStockPosting({
        verification,
        command: {
          operation: "RETURN",
          relatedPostingId: "missing",
          lines: [deductLine],
          reasonCode: "DISPENSE_ERROR",
          acknowledged: true,
        },
      }),
    ).toMatchObject({ allowed: false, code: "RELATED_POSTING_NOT_FOUND" });
  });

  it("blocks unknown reconciliation, excess quantity, and missing acknowledgement", () => {
    expect(
      evaluateStockPosting({
        verification,
        postings: [posting({ status: "PENDING_RECONCILIATION" })],
        command: {
          operation: "DEDUCT",
          postingKind: "FULL",
          lines: [deductLine],
          acknowledged: true,
        },
      }),
    ).toMatchObject({ allowed: false, code: "PENDING_RECONCILIATION" });
    expect(
      evaluateStockPosting({
        verification,
        command: {
          operation: "DEDUCT",
          postingKind: "PARTIAL",
          lines: [{ ...deductLine, actualBaseQuantity: "11" }],
          reasonCode: "PARTIAL_SUPPLY",
          acknowledged: true,
        },
      }),
    ).toMatchObject({ allowed: false, code: "QUANTITY_EXCEEDS_REMAINING" });
    expect(
      evaluateStockPosting({
        verification,
        command: {
          operation: "DEDUCT",
          postingKind: "PARTIAL",
          lines: [{ ...deductLine, actualBaseQuantity: "4" }],
          reasonCode: "PARTIAL_SUPPLY",
          acknowledged: true,
        },
      }).allowed,
    ).toBe(true);
  });

  it("aggregates posted, partial, returned and cancelled remainders", () => {
    const partial = posting({
      status: "PARTIALLY_DISPENSED",
      postingKind: "PARTIAL",
      lines: [{ ...deductLine, actualBaseQuantity: "4" }],
    });
    expect(buildStockLedger(verification, [partial]).aggregateStatus).toBe(
      "PARTIALLY_DISPENSED",
    );
    const returned = posting({
      id: "ret-1",
      operation: "RETURN",
      relatedPostingId: "post-1",
      status: "RETURNED",
      lines: [{ ...deductLine, actualBaseQuantity: "4" }],
    });
    expect(
      buildStockLedger(verification, [partial, returned]).aggregateStatus,
    ).toBe("RETURNED");
    const cancelled = posting({
      id: "can-1",
      operation: "CANCEL_REMAINDER",
      status: "CANCELLED",
      stockMutated: false,
    });
    expect(buildStockLedger(verification, [cancelled]).aggregateStatus).toBe(
      "CANCELLED",
    );
    expect(buildStockLedger(verification, [posting()]).aggregateStatus).toBe(
      "POSTED",
    );
  });
});
