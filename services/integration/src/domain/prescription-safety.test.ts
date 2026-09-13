import { describe, expect, it } from "vitest";
import {
  createEmptyClinicRulePack,
  createSyntheticTestRulePack,
} from "../adapters/safety/safety-rule-packs.js";
import {
  evaluatePrescriptionSafety,
  safetyCheckKinds,
  type PrescriptionSafetyInput,
} from "./prescription-safety.js";

const pack = createSyntheticTestRulePack();

function amoxLine(overrides: Record<string, unknown> = {}) {
  return {
    lineId: "line-1",
    drugCode: "SYN.AMOX",
    allergenCodes: ["SYN.PENICILLIN"],
    doseAmount: "500",
    doseUnit: "mg",
    route: "oral",
    frequency: "tid",
    durationDays: "7",
    ...overrides,
  };
}

function baselineInput(
  overrides: Partial<PrescriptionSafetyInput> = {},
): PrescriptionSafetyInput {
  return {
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
    lines: [amoxLine()],
    ...overrides,
  };
}

describe("evaluatePrescriptionSafety", () => {
  it("passes a complete physician candidate against the synthetic pack", () => {
    const result = evaluatePrescriptionSafety(baselineInput(), pack);
    expect(result.overallOutcome).toBe("PASS");
    expect(result.engineVersion).toBe("safety-engine-v1");
    expect(result.rulePackLicense).toBe("SYNTHETIC_TEST_ONLY");
    expect(result.findings).toHaveLength(safetyCheckKinds.length);
    expect(result.findings.every((item) => item.outcome === "PASS")).toBe(true);
  });

  it("abstains every family when the clinic pack is empty and never returns PASS", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput(),
      createEmptyClinicRulePack(),
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.rulePackLicense).toBe("FIRST_PARTY_CLINIC_AUTHORED");
    expect(
      result.findings.every(
        (item) =>
          item.outcome === "ABSTAIN" && item.code === "RULE_FAMILY_NOT_COVERED",
      ),
    ).toBe(true);
  });

  it("does not treat an unestablished allergy list as no known allergy", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "NOT_ESTABLISHED",
        },
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "ALLERGY",
          outcome: "ABSTAIN",
          code: "ALLERGY_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("blocks an active penicillin allergy against amoxicillin", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            { substanceCode: "SYN.PENICILLIN", clinicalStatus: "active" },
          ],
        },
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "ALLERGY",
          outcome: "BLOCK",
          code: "ALLERGY_MATCH",
        }),
      ]),
    );
  });

  it("rejects claiming allergies with an empty allergy list", () => {
    expect(() =>
      evaluatePrescriptionSafety(
        baselineInput({
          patientContext: {
            ...baselineInput().patientContext,
            allergyEstablishment: "HAS_ALLERGIES",
            allergies: [],
          },
        }),
        pack,
      ),
    ).toThrow(/无过敏/);
  });

  it("blocks warfarin-aspirin interaction including current medications", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          currentMedicationCodes: ["SYN.WARF"],
        },
        lines: [
          amoxLine({
            lineId: "line-asa",
            drugCode: "SYN.ASPIRIN",
            allergenCodes: [],
          }),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "INTERACTION",
          code: "INTERACTION_MATCH",
        }),
      ]),
    );
  });

  it("blocks duplicate NSAID therapy", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        lines: [
          amoxLine({
            lineId: "line-asa",
            drugCode: "SYN.ASPIRIN",
            allergenCodes: [],
          }),
          amoxLine({
            lineId: "line-ibu",
            drugCode: "SYN.IBU",
            allergenCodes: [],
          }),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DUPLICATE_THERAPY",
          code: "DUPLICATE_THERAPY_CLASS",
        }),
      ]),
    );
  });

  it("blocks a missing dose instead of inventing one", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: undefined, doseUnit: undefined })],
      }),
      pack,
    );
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "DOSE", code: "MISSING_DOSE" }),
      ]),
    );
    expect(result.overallOutcome).toBe("BLOCKED");
  });

  it("blocks a dose outside the authored range", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({ lines: [amoxLine({ doseAmount: "2000" })] }),
      pack,
    );
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          code: "DOSE_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("abstains when dose units would require conversion", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({ lines: [amoxLine({ doseUnit: "g" })] }),
      pack,
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "UNIT_UNCONVERTED",
        }),
      ]),
    );
  });

  it("blocks tetracycline below the minimum age", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 5 },
        lines: [amoxLine({ drugCode: "SYN.TETR", allergenCodes: [] })],
      }),
      pack,
    );
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "AGE", code: "AGE_OUT_OF_RANGE" }),
      ]),
    );
  });

  it("abstains age-restricted drugs when age is missing", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          ageYears: undefined,
        },
        lines: [amoxLine({ drugCode: "SYN.TETR", allergenCodes: [] })],
      }),
      pack,
    );
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          outcome: "ABSTAIN",
          code: "AGE_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("blocks ACE inhibitor in pregnancy and abstains when pregnancy is unknown", () => {
    const pregnant = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "PREGNANT",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      pack,
    );
    expect(pregnant.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          code: "PREGNANCY_BLOCK",
        }),
      ]),
    );

    const unknown = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      pack,
    );
    expect(unknown.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "ABSTAIN",
        }),
      ]),
    );
  });

  it("abstains when pediatric, pregnancy, hepatic or renal rules are unwritten", () => {
    const child = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 5 },
      }),
      pack,
    );
    expect(child.overallOutcome).toBe("ABSTAINED");
    expect(child.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          code: "PEDIATRIC_RULE_UNWRITTEN",
        }),
      ]),
    );

    const pregnant = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "PREGNANT",
        },
      }),
      pack,
    );
    expect(pregnant.overallOutcome).toBe("ABSTAINED");
    expect(pregnant.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          code: "PREGNANCY_RULE_UNWRITTEN",
        }),
      ]),
    );

    const hepatic = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          hepaticFunction: "IMPAIRED",
        },
      }),
      pack,
    );
    expect(hepatic.overallOutcome).toBe("ABSTAINED");
    expect(hepatic.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          code: "HEPATIC_RULE_UNWRITTEN",
        }),
      ]),
    );

    const renal = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          renalFunction: "IMPAIRED",
        },
      }),
      pack,
    );
    expect(renal.overallOutcome).toBe("ABSTAINED");
    expect(renal.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          code: "RENAL_RULE_UNWRITTEN",
        }),
      ]),
    );
  });

  it("blocks hepatic and renal impairment matches and contraindications", () => {
    const hepatic = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          hepaticFunction: "IMPAIRED",
        },
        lines: [amoxLine({ drugCode: "SYN.WARF", allergenCodes: [] })],
      }),
      pack,
    );
    expect(hepatic.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          code: "HEPATIC_IMPAIRMENT_BLOCK",
        }),
      ]),
    );

    const renal = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          renalFunction: "IMPAIRED",
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      pack,
    );
    expect(renal.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          code: "RENAL_IMPAIRMENT_BLOCK",
        }),
      ]),
    );

    const contra = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          conditionCodes: ["SYN.LACTIC_ACIDOSIS_RISK"],
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      pack,
    );
    expect(contra.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CONTRAINDICATION",
          code: "CONTRAINDICATION_MATCH",
        }),
      ]),
    );
  });

  it("blocks missing route, disallowed frequency, and excessive duration", () => {
    const missingRoute = evaluatePrescriptionSafety(
      baselineInput({ lines: [amoxLine({ route: undefined })] }),
      pack,
    );
    expect(missingRoute.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "ROUTE", code: "MISSING_ROUTE" }),
      ]),
    );

    const frequency = evaluatePrescriptionSafety(
      baselineInput({ lines: [amoxLine({ frequency: "qid" })] }),
      pack,
    );
    expect(frequency.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "FREQUENCY",
          code: "FREQUENCY_NOT_ALLOWED",
        }),
      ]),
    );

    const duration = evaluatePrescriptionSafety(
      baselineInput({ lines: [amoxLine({ durationDays: "30" })] }),
      pack,
    );
    expect(duration.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DURATION",
          code: "DURATION_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("blocks non-physician actors even if the request reached the engine", () => {
    const result = evaluatePrescriptionSafety(
      baselineInput({ actorQualification: "NONE" }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PROFESSIONAL_AUTHORITY",
          code: "PHYSICIAN_REQUIRED",
        }),
      ]),
    );
  });

  it("blocks established red flags and abstains when they are not established", () => {
    const blocked = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          redFlagCodes: ["SYN.SEVERE_BRADYCARDIA"],
        },
        lines: [amoxLine({ drugCode: "SYN.DIGOX", allergenCodes: [] })],
      }),
      pack,
    );
    expect(blocked.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RED_FLAG",
          code: "RED_FLAG_MATCH",
        }),
      ]),
    );

    const unknown = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          redFlagEstablishment: "NOT_ESTABLISHED",
          redFlagCodes: [],
        },
        lines: [amoxLine({ drugCode: "SYN.DIGOX", allergenCodes: [] })],
      }),
      pack,
    );
    expect(unknown.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RED_FLAG",
          outcome: "ABSTAIN",
          code: "RED_FLAG_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );
  });
});
