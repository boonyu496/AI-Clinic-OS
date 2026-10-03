import { describe, expect, it } from "vitest";
import {
  evaluatePrescriptionSignGate,
  prescriptionContentHash,
  prescriptionDeclineInputSchema,
  prescriptionDraftInputSchema,
  prescriptionDraftWriteSchema,
  prescriptionSignInputSchema,
  prescriptionUiCopy,
  statusUiLabel,
  type PrescriptionLineInput,
} from "./prescription.js";

const line: PrescriptionLineInput = {
  lineId: "line-1",
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  drugCode: "AMOX",
  drugDisplayName: "阿莫西林",
  allergenCodes: [],
  doseAmount: "500",
  doseUnit: "mg",
  doseUnitLabel: "毫克",
  route: "oral",
  routeLabel: "口服",
  frequency: "tid",
  frequencyLabel: "每日三次",
  durationDays: "5",
  totalQuantity: "21",
  dispensingUnit: "capsule",
  dispensingUnitLabel: "胶囊",
};

const boundPass = {
  overallOutcome: "PASS" as const,
  contentHash: prescriptionContentHash([line]),
  resultHash: "a".repeat(64),
  rulePackId: "pack",
  rulePackVersion: "1",
  rulePackContentHash: "b".repeat(64),
  evaluatedAt: "2026-09-07T00:00:00.000Z",
};

describe("prescription draft domain", () => {
  it("rejects empty lines, missing catalog bind and unknown units", () => {
    expect(() => prescriptionDraftInputSchema.parse({ lines: [] })).toThrow();
    expect(() =>
      prescriptionDraftInputSchema.parse({
        lines: [{ ...line, doseUnit: "UNKNOWN_UNIT" }],
      }),
    ).toThrow();
    expect(() =>
      prescriptionDraftWriteSchema.parse({
        lines: [
          { ...line, catalogItemId: undefined, totalQuantity: undefined },
        ],
      }),
    ).toThrow();
  });

  it("requires text when decline reason is other", () => {
    expect(() =>
      prescriptionDeclineInputSchema.parse({
        reasonCode: "OTHER_REQUIRES_TEXT",
      }),
    ).toThrow(/必须填写说明/);
    expect(
      prescriptionDeclineInputSchema.parse({
        reasonCode: "PATIENT_DECLINED",
      }).reasonCode,
    ).toBe("PATIENT_DECLINED");
  });

  it("never treats save copy as the sign action", () => {
    expect(prescriptionUiCopy.saveAction).toBe("保存处方草稿");
    expect(prescriptionUiCopy.signAction).toBe("签署正式处方");
    expect(prescriptionUiCopy.saveAction).not.toBe(
      prescriptionUiCopy.signAction,
    );
    expect(statusUiLabel("DRAFT")).toContain("非正式");
    expect(statusUiLabel("SIGNED")).toContain("已签署");
  });

  it("blocks signing without a matching safety evaluation", () => {
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
      }),
    ).toMatchObject({
      allowed: false,
      code: "SAFETY_EVALUATION_MISSING_OR_STALE",
    });
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: "c".repeat(64),
        boundSafety: boundPass,
      }),
    ).toMatchObject({
      allowed: false,
      code: "SAFETY_EVALUATION_MISSING_OR_STALE",
    });
  });

  it("forbids overriding a blocked safety result", () => {
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: { ...boundPass, overallOutcome: "BLOCKED" },
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "仍要开",
      }),
    ).toMatchObject({
      allowed: false,
      code: "SAFETY_BLOCKED_NO_OVERRIDE",
    });
  });

  it("requires explicit incomplete-check acknowledgment when safety abstains", () => {
    const abstained = {
      status: "DRAFT" as const,
      contentHash: boundPass.contentHash,
      boundSafety: { ...boundPass, overallOutcome: "ABSTAINED" as const },
    };
    expect(evaluatePrescriptionSignGate(abstained)).toMatchObject({
      allowed: false,
      code: "SAFETY_INCOMPLETE_ACK_REQUIRED",
    });
    expect(
      evaluatePrescriptionSignGate({
        ...abstained,
        acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
        acknowledgmentText: "已知晓空规则包未完成检查",
      }),
    ).toMatchObject({ allowed: true, code: "READY_TO_SIGN" });
  });

  it("allows signing a passed evaluation only through the explicit gate", () => {
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
      }),
    ).toMatchObject({ allowed: true, code: "READY_TO_SIGN" });
    expect(
      evaluatePrescriptionSignGate({
        status: "SIGNED",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
      }),
    ).toMatchObject({ allowed: false, code: "ALREADY_SIGNED" });
  });

  it("keeps sign payload optional except when abstaining", () => {
    expect(prescriptionSignInputSchema.parse({})).toEqual({});
  });
});
