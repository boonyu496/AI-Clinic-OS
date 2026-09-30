import { describe, expect, it } from "vitest";
import {
  assertCanLatch,
  assertCanRelease,
  assertCanSignOff,
  assertCanTransitionToReadOnly,
  latchStopWriteSchema,
  recordPaperReconciliationSchema,
  releaseStopWriteSchema,
  signOffReconciliationSchema,
  StopWriteRuleError,
  type PaperReconciliationDoctorSignOff,
  type PaperReconciliationRecord,
  type StopWriteLatchState,
} from "./stop-write-latch.js";

describe("StopWriteLatch Domain State Machine", () => {
  const activeState: StopWriteLatchState = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "ACTIVE",
    updatedAt: "2026-09-29T20:00:00.000Z",
  };

  const stopWriteState: StopWriteLatchState = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "STOP_WRITE",
    latchedAt: "2026-09-29T20:05:00.000Z",
    latchedBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
    reason: "主干网络闪断，启动纸质连续性演练",
    updatedAt: "2026-09-29T20:05:00.000Z",
  };

  const readOnlyState: StopWriteLatchState = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "READ_ONLY",
    latchedAt: "2026-09-29T20:05:00.000Z",
    latchedBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
    reason: "主干网络闪断，启动纸质连续性演练",
    transitionedToReadOnlyAt: "2026-09-29T20:30:00.000Z",
    transitionedToReadOnlyBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
    updatedAt: "2026-09-29T20:30:00.000Z",
  };

  const sampleSignOff: PaperReconciliationDoctorSignOff = {
    signedDoctorId: "doc-1",
    signedDoctorName: "张医生",
    signedAt: "2026-09-29T20:45:00.000Z",
    signOffNote: "纸质单据共5份已全部核验补录无误",
    summaryHash:
      "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
  };

  it("permits latching only when ACTIVE so an unfinished cycle cannot be replaced", () => {
    expect(() => assertCanLatch(activeState)).not.toThrow();
    expect(() => assertCanLatch(readOnlyState)).toThrowError(/只读对账周期/);
    expect(() => assertCanLatch(stopWriteState)).toThrow(StopWriteRuleError);
  });

  it("permits transition to READ_ONLY only from STOP_WRITE", () => {
    expect(() => assertCanTransitionToReadOnly(stopWriteState)).not.toThrow();
    expect(() => assertCanTransitionToReadOnly(activeState)).toThrow(
      StopWriteRuleError,
    );
    expect(() => assertCanTransitionToReadOnly(readOnlyState)).toThrow(
      StopWriteRuleError,
    );
  });

  it("permits doctor sign-off only in READ_ONLY mode and rejects unresolved discrepancies", () => {
    const matchedRecord: PaperReconciliationRecord = {
      id: "rec-1",
      tenantId: "ten_default",
      clinicId: "cli_default",
      paperDocType: "PAPER-RX",
      paperSerialNo: "P-RX-001",
      electronicReferenceId: "rx-101",
      patientIdentifier: "SYN-P-01",
      status: "MATCHED",
      officialReceiptId: "fhir:MedicationRequest/rx-101",
      reconciledBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
      reconciledAt: "2026-09-29T20:40:00.000Z",
      createdAt: "2026-09-29T20:40:00.000Z",
    };

    const flaggedRecord: PaperReconciliationRecord = {
      ...matchedRecord,
      id: "rec-2",
      paperDocType: "PAPER-CHARGE",
      status: "DISCREPANCY_FLAGGED",
      discrepancyNote: "纸质实收100元，系统账单挂账120元",
    };

    // Cannot sign off if not in READ_ONLY
    expect(() => assertCanSignOff(stopWriteState, [matchedRecord])).toThrow(
      StopWriteRuleError,
    );
    expect(() => assertCanSignOff(activeState, [matchedRecord])).toThrow(
      StopWriteRuleError,
    );

    // Cannot sign off if unresolved discrepancies exist
    expect(() =>
      assertCanSignOff(readOnlyState, [matchedRecord, flaggedRecord]),
    ).toThrow(StopWriteRuleError);

    // Allowed when records are all matched or resolved
    const resolvedRecord: PaperReconciliationRecord = {
      ...flaggedRecord,
      status: "RESOLVED",
      officialReceiptId: "erp:SalesInvoice/inv-101",
      discrepancyNote: "差额20元为手工优惠折扣，已补充入账凭证",
    };
    expect(() =>
      assertCanSignOff(readOnlyState, [matchedRecord, resolvedRecord]),
    ).not.toThrow();
    expect(() =>
      assertCanSignOff(readOnlyState, [
        { ...matchedRecord, officialReceiptId: undefined },
      ]),
    ).toThrowError(/回执/);

    // Rejects empty records (cannot sign off 0 records)
    expect(() => assertCanSignOff(readOnlyState, [])).toThrow(
      StopWriteRuleError,
    );
  });

  it("enforces doctor sign-off before releasing latch back to ACTIVE", () => {
    // Releasing while ACTIVE -> already active error
    expect(() => assertCanRelease(activeState, sampleSignOff)).toThrow(
      StopWriteRuleError,
    );

    // Releasing directly from STOP_WRITE -> must transition to READ_ONLY first
    expect(() => assertCanRelease(stopWriteState, sampleSignOff)).toThrow(
      StopWriteRuleError,
    );

    // Releasing from READ_ONLY without sign-off -> doctor sign-off required
    expect(() => assertCanRelease(readOnlyState, null)).toThrow(
      StopWriteRuleError,
    );

    // Releasing from READ_ONLY with valid sign-off -> success
    expect(() => assertCanRelease(readOnlyState, sampleSignOff)).not.toThrow();
  });

  it("rejects release if post-signoff records have discrepancies or empty records", () => {
    const matchedRecord: PaperReconciliationRecord = {
      id: "rec-1",
      tenantId: "ten_default",
      clinicId: "cli_default",
      paperDocType: "PAPER-RX",
      paperSerialNo: "P-RX-001",
      electronicReferenceId: "rx-101",
      patientIdentifier: "SYN-P-01",
      status: "MATCHED",
      reconciledBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
      reconciledAt: "2026-09-29T20:40:00.000Z",
      createdAt: "2026-09-29T20:40:00.000Z",
    };
    const flaggedRecord: PaperReconciliationRecord = {
      ...matchedRecord,
      id: "rec-2",
      paperDocType: "PAPER-CHARGE",
      status: "DISCREPANCY_FLAGGED",
      discrepancyNote: "未核实差额",
    };

    // Releasing with empty records array -> rejected
    expect(() => assertCanRelease(readOnlyState, sampleSignOff, [])).toThrow(
      StopWriteRuleError,
    );

    // Releasing with post-signoff unresolved discrepancy -> rejected
    expect(() =>
      assertCanRelease(readOnlyState, sampleSignOff, [
        matchedRecord,
        flaggedRecord,
      ]),
    ).toThrow(StopWriteRuleError);
  });

  it("validates request schemas correctly", () => {
    expect(() => latchStopWriteSchema.parse({ reason: "ok" })).toThrow();
    expect(
      latchStopWriteSchema.parse({ reason: "网络故障应急切换" }),
    ).toBeDefined();

    expect(
      recordPaperReconciliationSchema.parse({
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-001",
        electronicReferenceId: "med-req-1",
        patientIdentifier: "PT-TEST-01",
        status: "MATCHED",
      }),
    ).toBeDefined();

    expect(() =>
      recordPaperReconciliationSchema.parse({
        paperDocType: "INVALID_DOC",
        paperSerialNo: "",
        electronicReferenceId: "",
        patientIdentifier: "",
        status: "MATCHED",
      }),
    ).toThrow();

    expect(
      signOffReconciliationSchema.parse({
        signOffNote: "经主诊医生全量对账无误",
      }),
    ).toBeDefined();

    expect(
      releaseStopWriteSchema.parse({
        releaseNote: "系统与网络已稳定恢复正常",
      }),
    ).toBeDefined();
  });
});
