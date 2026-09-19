import { describe, expect, it } from "vitest";
import { createSyntheticTestRulePack } from "../adapters/safety/safety-rule-packs.js";
import type { MedicationRequestDto } from "./medication-record.js";
import { evaluatePrescriptionSafety } from "./prescription-safety.js";
import {
  adultDosageAppliesToPatient,
  assembleWholePrescriptionSafetyLines,
  decideApplyWholePrescription,
  matchInstructionIndications,
} from "./medication-candidate-applicability.js";

describe("matchInstructionIndications", () => {
  it("matches when a confirmed diagnosis ICD equals an instruction icd10Code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnosisCodes: ["J03.9", "J06.9"],
      indications: [{ text: "急性扁桃体炎", icd10Code: "J03.9" }],
    });
    expect(result).toMatchObject({
      outcome: "MATCH",
      code: "INDICATION_MATCH",
    });
  });

  it("abstains when the instruction has only free-text indications", () => {
    const result = matchInstructionIndications({
      confirmedDiagnosisCodes: ["J06.9"],
      indications: [{ text: "呼吸道感染" }],
    });
    expect(result.outcome).toBe("ABSTAIN");
    expect(result.code).toBe("INDICATION_CODE_NOT_ESTABLISHED");
  });

  it("abstains when confirmed diagnoses do not match instruction icd10Code", () => {
    const result = matchInstructionIndications({
      confirmedDiagnosisCodes: ["J06.9"],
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

function currentMed(
  overrides: Partial<MedicationRequestDto> = {},
): MedicationRequestDto {
  return {
    id: "mr-1",
    version: "1",
    status: "active",
    intent: "order",
    drugCode: "SYN.WARF",
    drugDisplayName: "华法林",
    ...overrides,
  };
}

describe("assembleWholePrescriptionSafetyLines", () => {
  it("combines current medications, draft lines, and the candidate as one prescription", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      currentMedications: [currentMed()],
      draftLines: [
        {
          lineId: "draft-ibu",
          drugCode: "SYN.IBU",
          allergenCodes: [],
        },
      ],
      candidateLine: {
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        allergenCodes: [],
      },
    });
    expect(lines.map((line) => line.drugCode)).toEqual([
      "SYN.WARF",
      "SYN.IBU",
      "SYN.ASPIRIN",
    ]);
  });

  it("replaces an existing draft line with the same candidate lineId", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      currentMedications: [],
      draftLines: [
        {
          lineId: "l4-aspirin",
          drugCode: "SYN.OLD",
          allergenCodes: [],
        },
      ],
      candidateLine: {
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        allergenCodes: [],
      },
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

  it("blocks write when current medication and candidate match an interaction rule", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      currentMedications: [currentMed()],
      draftLines: [],
      candidateLine: {
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        allergenCodes: [],
      },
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
    const decision = decideApplyWholePrescription(evaluation);
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    expect(decision.allowWrite).toBe(false);
    expect(decision.code).toBe("WHOLE_PRESCRIPTION_BLOCKED");
  });

  it("blocks write when a draft NSAID plus candidate NSAID is duplicate therapy", () => {
    const lines = assembleWholePrescriptionSafetyLines({
      currentMedications: [],
      draftLines: [
        {
          lineId: "draft-ibu",
          drugCode: "SYN.IBU",
          allergenCodes: [],
        },
      ],
      candidateLine: {
        lineId: "l4-aspirin",
        drugCode: "SYN.ASPIRIN",
        allergenCodes: [],
      },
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
    expect(decideApplyWholePrescription(evaluation).allowWrite).toBe(false);
  });
});
