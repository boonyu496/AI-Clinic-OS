import { describe, expect, it } from "vitest";
import {
  calculateExpectedLineQuantity,
  evaluateLineQuantityMismatch,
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

  it("calculates expected quantity and detects quantity mismatches", () => {
    const testLine: PrescriptionLineInput = {
      ...line,
      doseAmount: "1",
      doseUnit: "unit",
      doseUnitLabel: "单位",
      frequency: "tid",
      durationDays: "3",
      totalQuantity: "1", // mismatch! 1 * 3 * 3 = 9
      dispensingUnit: "unit",
      dispensingUnitLabel: "单位",
    };
    expect(calculateExpectedLineQuantity(testLine)).toBe("9");
    const evalMismatch = evaluateLineQuantityMismatch(testLine);
    expect(evalMismatch.isMismatch).toBe(true);
    expect(evalMismatch.expectedQuantity).toBe("9");

    // Correct quantity
    const matchedLine: PrescriptionLineInput = {
      ...testLine,
      totalQuantity: "9",
    };
    expect(evaluateLineQuantityMismatch(matchedLine).isMismatch).toBe(false);

    // evaluatePrescriptionSignGate blocks signing when mismatch exists
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
        lines: [testLine],
      }),
    ).toMatchObject({
      allowed: false,
      code: "PRESCRIPTION_QUANTITY_MISMATCH",
    });

    // evaluatePrescriptionSignGate passes when quantities match
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
        lines: [matchedLine],
      }),
    ).toMatchObject({
      allowed: true,
      code: "READY_TO_SIGN",
    });
  });

  it("uses catalog strength for cross-unit quantities and never treats one dose as one tablet", () => {
    const capsuleLine = {
      ...line,
      doseAmount: "1000",
      doseUnit: "mg" as const,
      frequency: "tid" as const,
      durationDays: "3",
      totalQuantity: "9",
      dispensingUnit: "capsule" as const,
    };
    const profile = {
      strengthAmount: "500",
      strengthUnit: "mg" as const,
      dispensingUnit: "capsule" as const,
    };
    expect(evaluateLineQuantityMismatch(capsuleLine, profile)).toMatchObject({
      isMismatch: true,
      expectedQuantity: "18",
    });
    expect(
      evaluateLineQuantityMismatch(
        { ...capsuleLine, totalQuantity: "18" },
        profile,
      ).isMismatch,
    ).toBe(false);
    expect(evaluateLineQuantityMismatch(capsuleLine)).toMatchObject({
      isMismatch: false,
      unverifiable: true,
    });
    expect(
      calculateExpectedLineQuantity(capsuleLine, {
        ...profile,
        strengthAmount: "0.5",
        strengthUnit: "g",
      }),
    ).toBe("18");
  });

  it("blocks signing when allergy facts have conflicts", () => {
    const snapshotWithConflict = {
      ...boundPass,
      snapshot: {
        capturedAt: "2026-09-07T00:00:00.000Z",
        timeZone: "Asia/Shanghai",
        patientId: "patient-1",
        encounterId: "encounter-1",
        families: [
          {
            id: "ALLERGY" as const,
            label: "过敏",
            status: "CONFLICT" as const,
            statusLabel: "冲突",
            detail: "病历自由文本提及潜在过敏事实，但尚未建立结构化过敏事实。",
          },
        ],
        incompleteFamilies: ["ALLERGY" as const],
        coverageComplete: false,
        sourceRefs: [],
        patientContext: {
          allergyEstablishment: "NOT_ESTABLISHED" as const,
          allergies: [],
          pregnancyLactation: "NOT_ESTABLISHED" as const,
          hepaticFunction: "NOT_ESTABLISHED" as const,
          renalFunction: "NOT_ESTABLISHED" as const,
          conditionEstablishment: "NOT_ESTABLISHED" as const,
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "NOT_ESTABLISHED" as const,
          redFlagCodes: [],
        },
        inputHash: "d".repeat(64),
      },
    };
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: snapshotWithConflict,
      }),
    ).toMatchObject({
      allowed: false,
      code: "ALLERGY_CONFLICT_BLOCKED",
    });
  });

  it("blocks signing when practitioner name is missing or 姓名未建立", () => {
    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
        practitionerDisplayName: "姓名未建立",
      }),
    ).toMatchObject({
      allowed: false,
      code: "PRACTITIONER_NAME_REQUIRED",
    });

    expect(
      evaluatePrescriptionSignGate({
        status: "DRAFT",
        contentHash: boundPass.contentHash,
        boundSafety: boundPass,
        practitionerDisplayName: "李医生",
      }),
    ).toMatchObject({
      allowed: true,
      code: "READY_TO_SIGN",
    });
  });
});
