import { describe, expect, it } from "vitest";
import { createClinicP0TcmCoreRulePack } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { productionSignedClinicP0CorePin } from "./safety-rule-pack-governance.js";
import {
  evaluateTcmPrescriptionSafety,
  tcmSafetyCheckKinds,
  type TcmPrescriptionSafetyInput,
} from "./tcm-prescription-safety.js";

const pack = createClinicP0TcmCoreRulePack();

function herb(
  lineId: string,
  herbCode: string,
  herbName: string,
  amountG = "9",
) {
  return { lineId, herbCode, herbName, amountG };
}

function input(
  overrides: Partial<TcmPrescriptionSafetyInput> = {},
): TcmPrescriptionSafetyInput {
  return {
    patientId: "11111111-1111-4111-8111-111111111111",
    actorQualification: "PHYSICIAN",
    pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
    herbs: [herb("line-1", "gancao", "甘草")],
    ...overrides,
  };
}

describe("evaluateTcmPrescriptionSafety", () => {
  it("passes a covered adult licorice-only candidate", () => {
    const result = evaluateTcmPrescriptionSafety(input(), pack);
    expect(result.overallOutcome).toBe("PASS");
    expect(result.findings).toHaveLength(tcmSafetyCheckKinds.length);
    expect(result.findings.every((item) => item.outcome === "PASS")).toBe(true);
  });

  it("blocks 十八反 甘草反甘遂", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "gancao", "甘草"),
          herb("line-2", "gansui", "甘遂", "1"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          outcome: "BLOCK",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
  });

  it("blocks 乌头组 aliases such as 附子 + 半夏", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "fuzi", "附子", "9"),
          herb("line-2", "banxia", "半夏", "9"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
  });

  it("blocks 十九畏 人参畏五灵脂", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "renshen", "人参"),
          herb("line-2", "wulingzhi", "五灵脂"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_NINETEEN_FEARS",
          outcome: "BLOCK",
          code: "NINETEEN_FEAR_MATCH",
        }),
      ]),
    );
  });

  it("blocks pregnancy-forbidden herbs and does not treat caution as a pass", () => {
    const forbidden = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "banxia", "半夏")],
      }),
      pack,
    );
    expect(forbidden.overallOutcome).toBe("BLOCKED");
    expect(forbidden.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_HERB_FORBIDDEN",
        }),
      ]),
    );

    const caution = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "honghua", "红花")],
      }),
      pack,
    );
    expect(caution.overallOutcome).toBe("BLOCKED");
    expect(caution.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_HERB_CAUTION",
        }),
      ]),
    );
  });

  it("abstains when pregnancy status is missing or the herb has no written pregnancy rule", () => {
    const missingStatus = evaluateTcmPrescriptionSafety(
      input({ pregnancyLactation: "NOT_ESTABLISHED" }),
      pack,
    );
    expect(missingStatus.overallOutcome).toBe("ABSTAINED");
    expect(missingStatus.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );

    const unwritten = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "gancao", "甘草")],
      }),
      pack,
    );
    expect(unwritten.overallOutcome).toBe("ABSTAINED");
    expect(unwritten.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_RULE_UNWRITTEN",
        }),
      ]),
    );
  });

  it("blocks toxic herbs over the recorded maximum and missing toxic doses", () => {
    const over = evaluateTcmPrescriptionSafety(
      input({ herbs: [herb("line-1", "fuzi", "附子", "20")] }),
      pack,
    );
    expect(over.overallOutcome).toBe("BLOCKED");
    expect(over.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_TOXIC_HERB",
          code: "TCM_TOXIC_HERB_OVER_LIMIT",
        }),
      ]),
    );

    const missing = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          {
            lineId: "line-1",
            herbCode: "fuzi",
            herbName: "附子",
          },
        ],
      }),
      pack,
    );
    expect(missing.overallOutcome).toBe("BLOCKED");
    expect(missing.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_TOXIC_HERB",
          code: "TCM_TOXIC_HERB_MISSING_DOSE",
        }),
        expect.objectContaining({
          checkKind: "TCM_DOSE_RANGE",
          code: "TCM_MISSING_DOSE",
        }),
      ]),
    );
  });

  it("abstains for herbs outside the core catalog and blocks non-physicians", () => {
    const uncovered = evaluateTcmPrescriptionSafety(
      input({ herbs: [herb("line-1", "unknown-herb", "未收录饮片")] }),
      pack,
    );
    expect(uncovered.overallOutcome).toBe("ABSTAINED");
    expect(uncovered.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_CATALOG",
          code: "TCM_HERB_NOT_COVERED",
        }),
      ]),
    );

    const nurse = evaluateTcmPrescriptionSafety(
      input({ actorQualification: "NONE" }),
      pack,
    );
    expect(nurse.overallOutcome).toBe("BLOCKED");
    expect(nurse.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROFESSIONAL_AUTHORITY",
          code: "TCM_PHYSICIAN_REQUIRED",
        }),
      ]),
    );
  });

  it("does not mutate or replace the signed western clinic.p0.core pin", () => {
    const western = createClinicP0CoreRulePack();
    expect(western.rulePackId).toBe("clinic.p0.core");
    expect(western.contentHash).toBe(
      productionSignedClinicP0CorePin.contentHash,
    );
    expect(pack.rulePackId).toBe("clinic.p0.tcm-core");
    expect(pack.contentHash).not.toBe(western.contentHash);
  });
});
