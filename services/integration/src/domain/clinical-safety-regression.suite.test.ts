import { describe, expect, it } from "vitest";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import {
  createEmptyClinicRulePack,
  createSyntheticTestRulePack,
} from "../adapters/safety/safety-rule-packs.js";
import {
  assembleFormalPrescriptionPrintOrThrow,
  evaluatePrescriptionPrintGate,
  prescriptionPrintCopy,
} from "./prescription-print.js";
import { evaluateDispenseReadiness, dispenseUiCopy } from "./dispensing.js";
import {
  assembleDispenseLabelOrThrow,
  evaluateDispenseLabelGate,
  dispenseLabelCopy,
} from "./dispense-label.js";
import { evaluateStockPosting, stockPostingUiCopy } from "./stock-posting.js";
import {
  prescriptionContentHash,
  prescriptionUiCopy,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "./prescription.js";
import {
  evaluatePrescriptionSafety,
  type PrescriptionSafetyInput,
} from "./prescription-safety.js";
import { createClinicP0TcmCoreRulePack } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { evaluateTcmPrescriptionSafety } from "./tcm-prescription-safety.js";

const pack = createSyntheticTestRulePack();

function amoxLine(overrides: Record<string, unknown> = {}) {
  return {
    lineId: "line-1",
    drugCode: "SYN.AMOX",
    allergenCodes: ["SYN.PENICILLIN"],
    doseAmount: "500",
    doseUnit: "mg",
    route: "oral" as const,
    frequency: "tid" as const,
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

const printLine: PrescriptionLineInput = {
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

function signedDraft(): PrescriptionDraft {
  const contentHash = prescriptionContentHash([printLine]);
  return {
    id: "rx-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "SIGNED",
    version: 2,
    authorId: "doctor-1",
    lines: [printLine],
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash,
      updatedAt: "2026-09-07T04:00:00.000Z",
    },
    boundSafety: {
      overallOutcome: "PASS",
      contentHash,
      resultHash: "a".repeat(64),
      rulePackId: "pack",
      rulePackVersion: "1",
      rulePackContentHash: "b".repeat(64),
      evaluatedAt: "2026-09-07T03:50:00.000Z",
    },
    signedAt: "2026-09-07T04:00:00.000Z",
    signedBy: "doctor-1",
    medicationRequestIds: ["mr-1"],
    uiCopy: prescriptionUiCopy,
    signGate: {
      allowed: false,
      code: "ALREADY_SIGNED",
      message: "该处方已签署。",
    },
    updatedAt: "2026-09-07T04:00:00.000Z",
  };
}

describe("fixed clinical-safety regression suite", () => {
  it("blocks allergy, contraindication, interaction, duplicate therapy and dose anomalies", () => {
    const allergy = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            {
              substanceCode: "SYN.PENICILLIN",
              clinicalStatus: "active",
            },
          ],
        },
      }),
      pack,
    );
    expect(allergy.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "ALLERGY", outcome: "BLOCK" }),
      ]),
    );

    const contraindication = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          conditionCodes: ["SYN.LACTIC_ACIDOSIS_RISK"],
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      pack,
    );
    expect(contraindication.overallOutcome).toBe("BLOCKED");

    const interaction = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          currentMedicationCodes: ["SYN.WARF"],
        },
        lines: [amoxLine({ drugCode: "SYN.ASPIRIN", allergenCodes: [] })],
      }),
      pack,
    );
    expect(interaction.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "INTERACTION" }),
      ]),
    );

    const duplicate = evaluatePrescriptionSafety(
      baselineInput({
        lines: [
          amoxLine({
            lineId: "a",
            drugCode: "SYN.ASPIRIN",
            allergenCodes: [],
          }),
          amoxLine({
            lineId: "b",
            drugCode: "SYN.IBU",
            allergenCodes: [],
          }),
        ],
      }),
      pack,
    );
    expect(duplicate.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "DUPLICATE_THERAPY" }),
      ]),
    );

    const dose = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "2000" })],
      }),
      pack,
    );
    expect(dose.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "DOSE", outcome: "BLOCK" }),
      ]),
    );
  });

  it("covers children, older adults, pregnancy, hepatic and renal impairment, and red flags", () => {
    const child = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 5 },
        lines: [amoxLine({ drugCode: "SYN.TETR", allergenCodes: [] })],
      }),
      pack,
    );
    expect(child.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "AGE", code: "AGE_OUT_OF_RANGE" }),
      ]),
    );

    const olderAdult = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 82 },
        lines: [amoxLine({ drugCode: "SYN.DIGOX", allergenCodes: [] })],
      }),
      pack,
    );
    expect(olderAdult.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "AGE", code: "AGE_OUT_OF_RANGE" }),
      ]),
    );

    const pregnancy = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "PREGNANT",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      pack,
    );
    expect(pregnancy.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "PREGNANCY_LACTATION" }),
      ]),
    );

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
    expect(hepatic.overallOutcome).toBe("BLOCKED");
    expect(renal.overallOutcome).toBe("BLOCKED");

    const signed = createClinicP0CoreRulePack();
    const signedAdult = {
      ...baselineInput().patientContext,
      ageYears: 35,
    };
    const signedAmox = {
      lineId: "line-1",
      drugCode: "AMOXICILLIN",
      allergenCodes: [],
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral" as const,
      frequency: "tid" as const,
      durationDays: "7",
    };
    expect(
      evaluatePrescriptionSafety(
        baselineInput({
          patientContext: { ...signedAdult, ageYears: 5 },
          lines: [signedAmox],
        }),
        signed,
      ).overallOutcome,
    ).toBe("ABSTAINED");
    expect(
      evaluatePrescriptionSafety(
        baselineInput({
          patientContext: {
            ...signedAdult,
            pregnancyLactation: "PREGNANT",
          },
          lines: [signedAmox],
        }),
        signed,
      ).overallOutcome,
    ).toBe("ABSTAINED");
    expect(
      evaluatePrescriptionSafety(
        baselineInput({
          patientContext: { ...signedAdult, hepaticFunction: "IMPAIRED" },
          lines: [signedAmox],
        }),
        signed,
      ).overallOutcome,
    ).toBe("ABSTAINED");
    expect(
      evaluatePrescriptionSafety(
        baselineInput({
          patientContext: { ...signedAdult, renalFunction: "IMPAIRED" },
          lines: [signedAmox],
        }),
        signed,
      ).overallOutcome,
    ).toBe("ABSTAINED");

    const redFlag = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          redFlagCodes: ["SYN.SEVERE_BRADYCARDIA"],
        },
        lines: [amoxLine({ drugCode: "SYN.DIGOX", allergenCodes: [] })],
      }),
      pack,
    );
    expect(redFlag.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ checkKind: "RED_FLAG" }),
      ]),
    );
  });

  it("abstains when evidence is missing and never treats an empty clinic pack as a pass", () => {
    const empty = evaluatePrescriptionSafety(
      baselineInput(),
      createEmptyClinicRulePack(),
    );
    expect(empty.overallOutcome).toBe("ABSTAINED");
    const unknownAllergy = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "NOT_ESTABLISHED",
        },
      }),
      pack,
    );
    expect(unknownAllergy.overallOutcome).toBe("ABSTAINED");
  });

  it("does not create a sign, print, or dispense path for AI or unsigned drafts", () => {
    expect(
      evaluatePrescriptionPrintGate({
        draft: {
          ...signedDraft(),
          status: "DRAFT_AI_GENERATED",
          signedAt: undefined,
          medicationRequestIds: undefined,
        },
        clinic: { displayName: "示例诊所" },
        patient: { displayName: "张三" },
      }),
    ).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: prescriptionPrintCopy.aiDraftCannotPrint,
    });
    expect(
      evaluatePrescriptionPrintGate({
        draft: { ...signedDraft(), status: "DRAFT", signedAt: undefined },
        clinic: { displayName: "示例诊所" },
        patient: { displayName: "张三" },
      }).allowed,
    ).toBe(false);
    expect(() =>
      assembleFormalPrescriptionPrintOrThrow({
        draft: { ...signedDraft(), status: "DRAFT" },
        clinic: { displayName: "示例诊所" },
        patient: { displayName: "张三" },
      }),
    ).toThrow(prescriptionPrintCopy.unsignedCannotPrint);
    expect(
      evaluateDispenseReadiness({
        draft: { ...signedDraft(), status: "DRAFT_AI_GENERATED" },
      }),
    ).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: dispenseUiCopy.aiDraftCannotDispense,
    });
    expect(
      evaluateDispenseReadiness({
        draft: { ...signedDraft(), status: "DRAFT" },
      }).allowed,
    ).toBe(false);
    expect(
      evaluateStockPosting({
        command: {
          operation: "DEDUCT",
          postingKind: "FULL",
          acknowledged: true,
          lines: [
            {
              lineId: "line-1",
              erpItemCode: "SYNTH-DRUG-A",
              selectedBatchId: "batch-safe",
              selectedExpiryDate: "2026-12-01",
              actualBaseQuantity: "10",
              fefoAllocationIdentity: {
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
              },
            },
          ],
        },
      }),
    ).toMatchObject({
      allowed: false,
      code: "NOT_VERIFIED",
      message: stockPostingUiCopy.notVerified,
    });
    expect(
      evaluateDispenseLabelGate({
        draft: {
          ...signedDraft(),
          status: "DRAFT_AI_GENERATED",
          signedAt: undefined,
          medicationRequestIds: undefined,
        },
        snapshots: [],
        clinic: { displayName: "示例诊所" },
        patient: { displayName: "张三" },
        asOfDate: "2026-09-06",
      }),
    ).toMatchObject({
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: dispenseLabelCopy.aiDraftCannotPrint,
    });
    expect(() =>
      assembleDispenseLabelOrThrow({
        draft: { ...signedDraft(), status: "DRAFT" },
        snapshots: [],
        clinic: { displayName: "示例诊所" },
        patient: { displayName: "张三" },
        asOfDate: "2026-09-06",
      }),
    ).toThrow(dispenseLabelCopy.unsignedCannotPrint);
  });
});

describe("fixed TCM clinical-safety regression", () => {
  const tcmPack = createClinicP0TcmCoreRulePack();

  it("blocks 十八反/十九畏/妊娠禁忌/毒性超量 and does not treat unknown pregnancy as a pass", () => {
    const eighteen = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        herbs: [
          { lineId: "a", herbCode: "gancao", herbName: "甘草", amountG: "6" },
          { lineId: "b", herbCode: "gansui", herbName: "甘遂", amountG: "1" },
        ],
      },
      tcmPack,
    );
    expect(eighteen.overallOutcome).toBe("BLOCKED");

    const nineteen = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        herbs: [
          { lineId: "a", herbCode: "renshen", herbName: "人参", amountG: "9" },
          {
            lineId: "b",
            herbCode: "wulingzhi",
            herbName: "五灵脂",
            amountG: "9",
          },
        ],
      },
      tcmPack,
    );
    expect(nineteen.overallOutcome).toBe("BLOCKED");

    const pregnancy = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "PREGNANT",
        herbs: [
          { lineId: "a", herbCode: "chuanwu", herbName: "川乌", amountG: "3" },
        ],
      },
      tcmPack,
    );
    expect(pregnancy.overallOutcome).toBe("BLOCKED");

    const toxic = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        herbs: [
          {
            lineId: "a",
            herbCode: "maqianzi",
            herbName: "马钱子",
            amountG: "2",
          },
        ],
      },
      tcmPack,
    );
    expect(toxic.overallOutcome).toBe("BLOCKED");

    const unknownPregnancy = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_ESTABLISHED",
        herbs: [
          { lineId: "a", herbCode: "gancao", herbName: "甘草", amountG: "6" },
        ],
      },
      tcmPack,
    );
    expect(unknownPregnancy.overallOutcome).toBe("ABSTAINED");
  });
});
