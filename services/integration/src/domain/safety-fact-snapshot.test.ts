import { describe, expect, it } from "vitest";
import { createSyntheticTestRulePack } from "../adapters/safety/safety-rule-packs.js";
import type { ConditionDto } from "./clinical-history.js";
import type { AllergyDto } from "./clinical-records.js";
import { evaluatePrescriptionSafety } from "./prescription-safety.js";
import {
  applySafetyFactSnapshot,
  assembleSafetyFactSnapshot,
} from "./safety-fact-snapshot.js";

const capturedAt = "2026-09-14T00:00:00.000Z";
const timeZone = "Asia/Shanghai";

function allergy(overrides: Partial<AllergyDto> = {}): AllergyDto {
  return {
    id: "allergy-1",
    version: "1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "227493005" }],
    recordedDate: "2026-09-05T09:00:00.000Z",
    recorderReference: "PractitionerRole/role-1",
    noKnownAllergy: false,
    ...overrides,
  };
}

function condition(overrides: Partial<ConditionDto> = {}): ConditionDto {
  return {
    id: "cond-1",
    version: "1",
    encounterId: "encounter-1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "38341003" }],
    recordedDate: "2026-09-05T09:00:00.000Z",
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<Parameters<typeof assembleSafetyFactSnapshot>[0]> = {},
) {
  return assembleSafetyFactSnapshot({
    capturedAt,
    timeZone,
    patientId: "patient-1",
    encounterId: "encounter-1",
    birthDate: "1990-01-15",
    allergies: [],
    conditions: [],
    ...overrides,
  });
}

describe("assembleSafetyFactSnapshot", () => {
  it("computes age from Patient birthDate in the clinic timezone", () => {
    const result = snapshot();
    expect(result.ageYears).toBe(36);
    expect(result.families.find((item) => item.id === "AGE")).toMatchObject({
      status: "CONFIRMED",
      statusLabel: "已确认",
    });
    expect(result.patientContext.ageYears).toBe(36);
  });

  it("does not treat an empty allergy history as no-known-allergy", () => {
    const result = snapshot({ allergies: [] });
    expect(result.patientContext.allergyEstablishment).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.allergies).toEqual([]);
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "NOT_ESTABLISHED",
    );
    expect(result.coverageComplete).toBe(false);
    expect(result.incompleteFamilies).toContain("ALLERGY");
  });

  it("keeps confirmed NKA distinct from an empty history", () => {
    const result = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
      ],
    });
    expect(result.patientContext.allergyEstablishment).toBe("NO_KNOWN_ALLERGY");
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFIRMED",
    );
  });

  it("marks allergy conflict when NKA and active allergies coexist", () => {
    const result = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
        allergy({ id: "allergy-2" }),
      ],
    });
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFLICT",
    );
    expect(result.patientContext.allergyEstablishment).toBe("NOT_ESTABLISHED");
  });

  it("does not invent not-pregnant, normal organs, or no current meds from empty facts", () => {
    const result = snapshot();
    expect(result.patientContext.pregnancyLactation).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.renalFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.currentMedicationCodes).toEqual([]);
    expect(
      result.families.find((item) => item.id === "CURRENT_MEDICATION")?.status,
    ).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.redFlagEstablishment).toBe("NOT_ESTABLISHED");
  });

  it("maps a confirmed pregnancy condition without treating empty as not-pregnant", () => {
    const result = snapshot({
      conditions: [
        condition({
          code: [{ system: "http://snomed.info/sct", code: "77386006" }],
        }),
      ],
    });
    expect(result.patientContext.pregnancyLactation).toBe("PREGNANT");
    expect(
      result.families.find((item) => item.id === "PREGNANCY_LACTATION")?.status,
    ).toBe("CONFIRMED");
  });

  it("leaves age unestablished when birthDate is missing", () => {
    const result = snapshot({ birthDate: undefined });
    expect(result.ageYears).toBeUndefined();
    expect(result.patientContext.ageYears).toBeUndefined();
    expect(result.families.find((item) => item.id === "AGE")?.status).toBe(
      "NOT_ESTABLISHED",
    );
  });
});

describe("applySafetyFactSnapshot", () => {
  it("forces ABSTAINED when families are incomplete even if the engine returned PASS", () => {
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        encounterId: "22222222-2222-4222-8222-222222222222",
        actorQualification: "PHYSICIAN",
        patientContext: {
          allergyEstablishment: "NO_KNOWN_ALLERGY",
          allergies: [],
          ageYears: 30,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
          hepaticFunction: "NORMAL",
          renalFunction: "NORMAL",
          conditionEstablishment: "ESTABLISHED",
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "ESTABLISHED",
          redFlagCodes: [],
        },
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: ["SYN.PENICILLIN"],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("PASS");
    const bound = applySafetyFactSnapshot(evaluation, snapshot());
    expect(bound.overallOutcome).toBe("ABSTAINED");
    expect(
      bound.findings.some((item) => item.code.startsWith("SAFETY_FACT_")),
    ).toBe(true);
  });

  it("keeps BLOCKED when the engine already blocked", () => {
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: {
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            { substanceCode: "SYN.PENICILLIN", clinicalStatus: "active" },
          ],
          ageYears: 30,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
          hepaticFunction: "NORMAL",
          renalFunction: "NORMAL",
          conditionEstablishment: "ESTABLISHED",
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "ESTABLISHED",
          redFlagCodes: [],
        },
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: ["SYN.PENICILLIN"],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    const bound = applySafetyFactSnapshot(evaluation, snapshot());
    expect(bound.overallOutcome).toBe("BLOCKED");
  });
});
