import { describe, expect, it } from "vitest";
import { createSyntheticTestRulePack } from "../adapters/safety/safety-rule-packs.js";
import { evaluatePrescriptionSafety } from "./prescription-safety.js";
import {
  adultDosageAppliesToPatient,
  assembleWholePrescriptionSafetyLines,
  decideApplyWholePrescription,
  matchInstructionIndications,
} from "./medication-candidate-applicability.js";

describe("matchInstructionIndications", () => {
  it("matches an indication category prefix to a more specific confirmed ICD-10 code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
      ],
      indications: [{ text: "急性上呼吸道感染", icd10Code: "J06" }],
    });
    expect(result.outcome).toBe("MATCH");
  });

  it("does not let a more specific indication cover a shorter diagnosis code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J06" },
      ],
      indications: [{ text: "急性上呼吸道感染", icd10Code: "J06.9" }],
    });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("INDICATION_NOT_MATCHED");
  });

  it("matches when a confirmed ICD-10 coding equals an instruction icd10Code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J03.9" },
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
      ],
      indications: [{ text: "急性扁桃体炎", icd10Code: "J03.9" }],
    });
    expect(result).toMatchObject({
      outcome: "MATCH",
      code: "INDICATION_MATCH",
    });
  });

  it("matches approved NHC ICD-10 clinical system codes", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "urn:ai-clinic:nhc-icd10-clinical:2.0", code: "j03.9" },
      ],
      indications: [{ text: "急性扁桃体炎", icd10Code: "J03.9" }],
    });
    expect(result.outcome).toBe("MATCH");
  });

  it("does not treat a SNOMED coding with the same code string as an ICD-10 match", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [{ system: "http://snomed.info/sct", code: "J03.9" }],
      indications: [{ text: "急性扁桃体炎", icd10Code: "J03.9" }],
    });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("INDICATION_NOT_MATCHED");
  });

  it("abstains when the instruction has only free-text indications", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
      ],
      indications: [{ text: "呼吸道感染" }],
    });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("INDICATION_CODE_NOT_ESTABLISHED");
  });

  it("abstains when confirmed diagnoses do not match instruction icd10Code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnoses: [
        { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
      ],
      indications: [{ text: "急性扁桃体炎", icd10Code: "J03.9" }],
    });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("INDICATION_NOT_MATCHED");
  });
});

describe("adultDosageAppliesToPatient", () => {
  it("allows adult dosage for an established adult age", () => {
    expect(adultDosageAppliesToPatient({ ageYears: 36 })).toMatchObject({
      outcome: "ALLOW",
    });
  });

  it("abstains when age is not established", () => {
    const result = adultDosageAppliesToPatient({});
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("PEDIATRIC_DOSAGE_NOT_ESTABLISHED");
  });

  it("abstains rather than applying adultDosage to a child", () => {
    const result = adultDosageAppliesToPatient({ ageYears: 8 });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("PEDIATRIC_DOSAGE_NOT_ESTABLISHED");
  });
});

function completeLine(overrides: {
  lineId: string;
  drugCode: string;
  allergenCodes?: string[];
  doseAmount?: string;
  doseUnit?: "mg";
  route?: "oral";
  frequency?: "tid";
  durationDays?: string;
}) {
  return {
    allergenCodes: [] as string[],
    doseAmount: "500",
    doseUnit: "mg" as const,
    route: "oral" as const,
    frequency: "tid" as const,
    durationDays: "7",
    ...overrides,
  };
}

describe("assembleWholePrescriptionSafetyLines", () => {
  it("includes only draft lines and the candidate, not current medications", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      draftLines: [
        completeLine({
          lineId: "draft-ibu",
          drugCode: "SYN.IBU",
          doseAmount: "200",
        }),
      ],
      candidateLine: completeLine({
        lineId: "l4-amox",
        drugCode: "SYN.AMOX",
      }),
    });
    expect(lines.map((line) => line.drugCode)).toEqual(["SYN.IBU", "SYN.AMOX"]);
    expect(lines.some((line) => line.lineId.startsWith("current:"))).toBe(
      false,
    );
  });

  it("replaces an existing draft line with the same candidate lineId", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      draftLines: [
        completeLine({
          lineId: "l4-aspirin",
          drugCode: "SYN.OLD",
        }),
      ],
      candidateLine: completeLine({
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        doseAmount: "100",
      }),
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.drugCode).toBe("SYN.ASPIRIN");
  });
});

describe("decideApplyWholePrescription", () => {
  const adultContext = {
    allergyEstablishment: "NO_KNOWN_ALLERGY" as const,
    allergies: [],
    pregnancyLactation: "NOT_ESTABLISHED" as const,
    hepaticFunction: "NOT_ESTABLISHED" as const,
    renalFunction: "NOT_ESTABLISHED" as const,
    conditionEstablishment: "ESTABLISHED" as const,
    conditionCodes: ["J03.9"],
    currentMedicationCodes: [] as string[],
    redFlagEstablishment: "NOT_ESTABLISHED" as const,
    redFlagCodes: [] as string[],
    ageYears: 36,
  };

  it("does not treat an unrelated current medication as a prescription line missing dose fields", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      draftLines: [],
      candidateLine: completeLine({
        lineId: "l4-amox",
        drugCode: "SYN.AMOX",
      }),
    });
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "patient-1",
        encounterId: "encounter-1",
        actorQualification: "PHYSICIAN",
        patientContext: {
          ...adultContext,
          currentMedicationCodes: ["SYN.WARF"],
        },
        lines,
      },
      createSyntheticTestRulePack(),
    );
    const decision = decideApplyWholePrescription(evaluation);
    expect(
      evaluation.findings.some((item) =>
        [
          "MISSING_DOSE",
          "MISSING_ROUTE",
          "MISSING_FREQUENCY",
          "MISSING_DURATION",
        ].includes(item.code),
      ),
    ).toBe(false);
    expect(evaluation.overallOutcome).not.toBe("BLOCKED");
    expect(decision.allowWrite).toBe(true);
  });

  it("blocks write when current medication codes and candidate match an interaction rule", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      draftLines: [],
      candidateLine: completeLine({
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        doseAmount: "100",
      }),
    });
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "patient-1",
        encounterId: "encounter-1",
        actorQualification: "PHYSICIAN",
        patientContext: {
          ...adultContext,
          currentMedicationCodes: ["SYN.WARF"],
        },
        lines,
      },
      createSyntheticTestRulePack(),
    );
    const decision = decideApplyWholePrescription(evaluation);
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    expect(
      evaluation.findings.some((item) => item.code === "INTERACTION_MATCH"),
    ).toBe(true);
    expect(decision.allowWrite).toBe(false);
    expect(decision.code).toBe("WHOLE_PRESCRIPTION_BLOCKED");
  });

  it("blocks write when a draft NSAID plus candidate NSAID is duplicate therapy", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      draftLines: [
        completeLine({
          lineId: "draft-ibu",
          drugCode: "SYN.IBU",
          doseAmount: "200",
        }),
      ],
      candidateLine: completeLine({
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        doseAmount: "100",
      }),
    });
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "patient-1",
        encounterId: "encounter-1",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext,
        lines,
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    expect(
      evaluation.findings.some(
        (item) =>
          item.code === "DUPLICATE_THERAPY_CLASS" ||
          item.code === "DUPLICATE_THERAPY_DRUG",
      ),
    ).toBe(true);
    expect(decideApplyWholePrescription(evaluation).allowWrite).toBe(false);
  });
});
