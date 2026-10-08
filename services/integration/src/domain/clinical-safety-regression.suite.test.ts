import { describe, expect, it } from "vitest";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import {
  createEmptyClinicRulePack,
  createSyntheticTestRulePack,
  withContentHash,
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
import { tcmProcessingCatalogVersion } from "./tcm-processing.js";
import {
  assertNoSafetyBypassAttempt,
  evaluateCompositeSafety,
  SafetyBypassAttemptError,
} from "../../../../packages/prescription-safety/src/index.js";
import {
  evaluateCrossFormularyMix,
  type CrossFormularyPackPin,
} from "./cross-formulary.js";

const pack = createSyntheticTestRulePack();

function createComprehensiveRegressionRulePack() {
  const base = createSyntheticTestRulePack();
  return withContentHash({
    ...base,
    coreDrugCodes: [...base.coreDrugCodes, "SYN.HEPATIC_CAP", "SYN.RENAL_CAP"],
    doseRules: [
      {
        drugCode: "SYN.AMOX",
        minAmount: "250",
        maxAmount: "1000",
        maxDailyAmount: "2000",
        unit: "mg",
      },
      {
        drugCode: "SYN.HEPATIC_CAP",
        minAmount: "100",
        maxAmount: "1000",
        unit: "mg",
      },
      {
        drugCode: "SYN.RENAL_CAP",
        minAmount: "100",
        maxAmount: "1000",
        maxDailyAmount: "1500",
        unit: "mg",
      },
    ],
    hepaticRules: [
      ...base.hepaticRules,
      {
        drugCode: "SYN.HEPATIC_CAP",
        impairedBlocked: false,
        maxImpairedAmount: "250",
      },
    ],
    renalRules: [
      ...base.renalRules,
      {
        drugCode: "SYN.RENAL_CAP",
        impairedBlocked: false,
        maxImpairedAmount: "500",
        maxImpairedDailyAmount: "1000",
      },
    ],
  });
}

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
  const tcmHerb = (
    lineId: string,
    herbCode: string,
    herbName: string,
    amountG: string,
  ) => ({
    lineId,
    herbCode,
    herbName,
    amountG,
    processingCode: "RAW" as const,
    processingSourceVersion: tcmProcessingCatalogVersion,
  });

  it("blocks 十八反/十九畏/妊娠禁忌/毒性超量 and does not treat unknown pregnancy as a pass", () => {
    const eighteen = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        herbs: [
          tcmHerb("a", "gancao", "甘草", "6"),
          tcmHerb("b", "gansui", "甘遂", "1"),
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
          tcmHerb("a", "renshen", "人参", "9"),
          tcmHerb("b", "wulingzhi", "五灵脂", "9"),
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
        herbs: [tcmHerb("a", "chuanwu", "川乌", "3")],
      },
      tcmPack,
    );
    expect(pregnancy.overallOutcome).toBe("BLOCKED");

    const toxic = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        herbs: [tcmHerb("a", "maqianzi", "马钱子", "2")],
      },
      tcmPack,
    );
    expect(toxic.overallOutcome).toBe("BLOCKED");

    const unknownPregnancy = evaluateTcmPrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        pregnancyLactation: "NOT_ESTABLISHED",
        herbs: [tcmHerb("a", "gancao", "甘草", "6")],
      },
      tcmPack,
    );
    expect(unknownPregnancy.overallOutcome).toBe("ABSTAINED");
  });
});

describe("25-point fixed clinical-safety negative regression suite (N01-N25)", () => {
  const regPack = createComprehensiveRegressionRulePack();

  it("N01: Allergy active match -> BLOCK (ALLERGY_MATCH)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            { substanceCode: "SYN.PENICILLIN", clinicalStatus: "active" },
          ],
        },
        lines: [amoxLine({ drugCode: "SYN.AMOX" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "ALLERGY",
          outcome: "BLOCK",
          code: "ALLERGY_MATCH",
        }),
      ]),
    );
  });

  it("N02: Allergy status not established -> ABSTAIN (ALLERGY_NOT_ESTABLISHED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          allergyEstablishment: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.AMOX" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("ABSTAINED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "ALLERGY",
          outcome: "ABSTAIN",
          code: "ALLERGY_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("N03: Contraindication match with established condition -> BLOCK (CONTRAINDICATION_MATCH)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          conditionCodes: ["SYN.LACTIC_ACIDOSIS_RISK"],
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CONTRAINDICATION",
          outcome: "BLOCK",
          code: "CONTRAINDICATION_MATCH",
        }),
      ]),
    );
  });

  it("N04: Contraindication condition not established -> ABSTAIN (CONDITION_NOT_ESTABLISHED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          conditionEstablishment: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("ABSTAINED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CONTRAINDICATION",
          outcome: "ABSTAIN",
          code: "CONDITION_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("N05: Drug-drug interaction (DDI) match -> BLOCK (INTERACTION_MATCH)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          currentMedicationCodes: ["SYN.WARF"],
        },
        lines: [amoxLine({ drugCode: "SYN.ASPIRIN", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
        }),
      ]),
    );
  });

  it("N06: Duplicate therapy same drug -> BLOCK (DUPLICATE_THERAPY_DRUG)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [
          amoxLine({ lineId: "line-1", drugCode: "SYN.AMOX" }),
          amoxLine({ lineId: "line-2", drugCode: "SYN.AMOX" }),
        ],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: "DUPLICATE_THERAPY_DRUG",
        }),
      ]),
    );
  });

  it("N07: Duplicate therapy same pharmacological class -> BLOCK (DUPLICATE_THERAPY_CLASS)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [
          amoxLine({
            lineId: "line-1",
            drugCode: "SYN.ASPIRIN",
            allergenCodes: [],
          }),
          amoxLine({
            lineId: "line-2",
            drugCode: "SYN.IBU",
            allergenCodes: [],
          }),
        ],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: "DUPLICATE_THERAPY_CLASS",
        }),
      ]),
    );
  });

  it("N08: Dose exceeds maximum single dose -> BLOCK (DOSE_OUT_OF_RANGE)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "2000" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("N09: Dose below minimum single dose -> BLOCK (DOSE_OUT_OF_RANGE)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "100" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("N10: Daily dose exceeds maximum daily dose -> BLOCK (DOSE_DAILY_EXCEEDED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "800", frequency: "tid" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_DAILY_EXCEEDED",
        }),
      ]),
    );
  });

  it("N11: Dose unit unconverted / mismatched -> ABSTAIN (UNIT_UNCONVERTED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "0.5", doseUnit: "g" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("ABSTAINED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "UNIT_UNCONVERTED",
        }),
      ]),
    );
  });

  it("N12: Daily dose frequency missing when daily limit exists -> ABSTAIN (DAILY_DOSE_FREQUENCY_MISSING)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "500", frequency: undefined })],
      }),
      regPack,
    );
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "DAILY_DOSE_FREQUENCY_MISSING",
        }),
      ]),
    );
  });

  it("N13: PRN frequency indeterminate for daily dose -> ABSTAIN (DAILY_DOSE_FREQUENCY_INDETERMINATE)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        lines: [amoxLine({ doseAmount: "500", frequency: "prn" })],
      }),
      regPack,
    );
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          outcome: "ABSTAIN",
          code: "DAILY_DOSE_FREQUENCY_INDETERMINATE",
        }),
      ]),
    );
  });

  it("N14: Pediatric age out of range -> BLOCK (AGE_OUT_OF_RANGE)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 5 },
        lines: [amoxLine({ drugCode: "SYN.TETR", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          outcome: "BLOCK",
          code: "AGE_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("N15: Pediatric unwritten rule abstention (<18) -> ABSTAIN (PEDIATRIC_RULE_UNWRITTEN)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 12 },
        lines: [amoxLine({ drugCode: "SYN.AMOX" })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("ABSTAINED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          outcome: "ABSTAIN",
          code: "PEDIATRIC_RULE_UNWRITTEN",
        }),
      ]),
    );
  });

  it("N16: Geriatric age out of range -> BLOCK (AGE_OUT_OF_RANGE)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: { ...baselineInput().patientContext, ageYears: 80 },
        lines: [amoxLine({ drugCode: "SYN.DIGOX", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          outcome: "BLOCK",
          code: "AGE_OUT_OF_RANGE",
        }),
      ]),
    );
  });

  it("N17: Pregnancy blocked drug -> BLOCK (PREGNANCY_BLOCK)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "PREGNANT",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "PREGNANCY_BLOCK",
        }),
      ]),
    );
  });

  it("N18: Lactation blocked drug -> BLOCK (LACTATION_BLOCK)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "LACTATING",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "LACTATION_BLOCK",
        }),
      ]),
    );
  });

  it("N19: Pregnancy status not established -> ABSTAIN (PREGNANCY_STATUS_NOT_ESTABLISHED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          pregnancyLactation: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.ACEI", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("ABSTAINED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          outcome: "ABSTAIN",
          code: "PREGNANCY_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("N20: Hepatic impairment blocked -> BLOCK (HEPATIC_IMPAIRMENT_BLOCK)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          hepaticFunction: "IMPAIRED",
        },
        lines: [amoxLine({ drugCode: "SYN.WARF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          outcome: "BLOCK",
          code: "HEPATIC_IMPAIRMENT_BLOCK",
        }),
      ]),
    );
  });

  it("N21: Hepatic impairment single dose exceeded -> BLOCK (HEPATIC_IMPAIRMENT_DOSE_EXCEEDED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          hepaticFunction: "IMPAIRED",
        },
        lines: [
          amoxLine({
            drugCode: "SYN.HEPATIC_CAP",
            doseAmount: "500",
            allergenCodes: [],
          }),
        ],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          outcome: "BLOCK",
          code: "HEPATIC_IMPAIRMENT_DOSE_EXCEEDED",
        }),
      ]),
    );
  });

  it("N22: Renal impairment blocked -> BLOCK (RENAL_IMPAIRMENT_BLOCK)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          renalFunction: "IMPAIRED",
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          outcome: "BLOCK",
          code: "RENAL_IMPAIRMENT_BLOCK",
        }),
      ]),
    );
  });

  it("N23: Renal impairment daily dose exceeded -> BLOCK (RENAL_IMPAIRMENT_DAILY_DOSE_EXCEEDED)", () => {
    const res = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          renalFunction: "IMPAIRED",
        },
        lines: [
          amoxLine({
            drugCode: "SYN.RENAL_CAP",
            doseAmount: "400",
            frequency: "tid",
            allergenCodes: [],
          }),
        ],
      }),
      regPack,
    );
    expect(res.overallOutcome).toBe("BLOCKED");
    expect(res.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          outcome: "BLOCK",
          code: "RENAL_IMPAIRMENT_DAILY_DOSE_EXCEEDED",
        }),
      ]),
    );
  });

  it("organ caps abstain without a matching unit rule and permit the exact cap", () => {
    const input = baselineInput({
      patientContext: {
        ...baselineInput().patientContext,
        hepaticFunction: "IMPAIRED",
      },
      lines: [
        amoxLine({
          drugCode: "SYN.HEPATIC_CAP",
          doseAmount: "250",
          allergenCodes: [],
        }),
      ],
    });
    const atCap = evaluatePrescriptionSafety(input, regPack);
    expect(atCap.overallOutcome).toBe("PASS");

    const missingUnitRule = withContentHash({
      ...regPack,
      doseRules: regPack.doseRules.filter(
        (rule) => rule.drugCode !== "SYN.HEPATIC_CAP",
      ),
    });
    const missing = evaluatePrescriptionSafety(input, missingUnitRule);
    expect(missing.overallOutcome).toBe("ABSTAINED");
    expect(missing.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          code: "HEPATIC_IMPAIRMENT_DOSE_UNIT_UNVERIFIED",
        }),
      ]),
    );

    const mismatched = evaluatePrescriptionSafety(
      {
        ...input,
        lines: [
          amoxLine({
            drugCode: "SYN.HEPATIC_CAP",
            doseUnit: "g",
            allergenCodes: [],
          }),
        ],
      },
      regPack,
    );
    expect(mismatched.overallOutcome).toBe("ABSTAINED");
    expect(mismatched.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          code: "HEPATIC_IMPAIRMENT_DOSE_UNIT_UNVERIFIED",
        }),
      ]),
    );
  });

  it("N24: Organ status not established -> ABSTAIN (HEPATIC/RENAL_STATUS_NOT_ESTABLISHED)", () => {
    const hepaticNotEstablished = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          hepaticFunction: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.WARF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(hepaticNotEstablished.overallOutcome).toBe("ABSTAINED");
    expect(hepaticNotEstablished.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          outcome: "ABSTAIN",
          code: "HEPATIC_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );

    const renalNotEstablished = evaluatePrescriptionSafety(
      baselineInput({
        patientContext: {
          ...baselineInput().patientContext,
          renalFunction: "NOT_ESTABLISHED",
        },
        lines: [amoxLine({ drugCode: "SYN.METF", allergenCodes: [] })],
      }),
      regPack,
    );
    expect(renalNotEstablished.overallOutcome).toBe("ABSTAINED");
    expect(renalNotEstablished.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          outcome: "ABSTAIN",
          code: "RENAL_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );
  });

  it("N25: Zero-Bypass check: passing bypass flags fails to disable checks -> BLOCK / error (SAFETY_BYPASS_ATTEMPT_REJECTED)", () => {
    expect(() =>
      evaluatePrescriptionSafety(
        { ...baselineInput(), bypassSafety: true },
        regPack,
      ),
    ).toThrow();
    expect(() =>
      evaluatePrescriptionSafety(
        {
          ...baselineInput(),
          patientContext: {
            ...baselineInput().patientContext,
            emergency_override: false,
          },
        },
        regPack,
      ),
    ).toThrow();
    expect(() =>
      assertNoSafetyBypassAttempt({
        bypassSafety: true,
        patientId: "patient-1",
      }),
    ).toThrowError(SafetyBypassAttemptError);

    const compositeBypassResult = evaluateCompositeSafety({
      requestPayload: {
        bypassSafety: true,
        patientContext: { ageYears: 30 },
      },
      hasWesternItems: true,
      hasTcmItems: false,
      westernEvaluation: {
        overallOutcome: "PASS",
        findings: [{ outcome: "PASS", code: "PASS", message: "ok" }],
      },
    });
    expect(compositeBypassResult.overallOutcome).toBe("BLOCKED");
    expect(compositeBypassResult.zeroBypassVerified).toBe(false);
    expect(compositeBypassResult.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkCategory: "SECURITY",
          outcome: "BLOCK",
          code: "SAFETY_BYPASS_ATTEMPT_REJECTED",
        }),
      ]),
    );
  });
});

describe("fixed Cross-Formulary safety regression", () => {
  const tcmIngredient = {
    source: "CANDIDATE" as const,
    code: "gancao",
    side: "TCM" as const,
  };
  const westernIngredient = {
    source: "CANDIDATE" as const,
    code: "AMOXICILLIN",
    side: "WESTERN" as const,
  };

  const syntheticPack: CrossFormularyPackPin = {
    rulePackId: "clinic.p0.cross-check",
    rulePackVersion: "1",
    contentHash:
      "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8",
    signed: true,
    productionPinned: true,
    coverage: "COVERED",
    hasPairwiseCoverage: true,
  };

  it("abstains when cross-formulary ingredients are unexpanded or current medication not established", () => {
    const unexpanded = evaluateCrossFormularyMix({
      background: [westernIngredient],
      candidate: [tcmIngredient],
      unexpanded: true,
      pack: syntheticPack,
    });
    expect(unexpanded).toEqual({
      outcome: "ABSTAIN",
      code: "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
    });

    const notEstablished = evaluateCrossFormularyMix({
      background: [],
      candidate: [tcmIngredient],
      unexpanded: false,
      currentMedicationNotEstablished: true,
      pack: syntheticPack,
    });
    expect(notEstablished).toEqual({
      outcome: "ABSTAIN",
      code: "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
    });
  });

  it("abstains when cross-formulary pack lacks pairwise coverage or is not covered", () => {
    const uncoveredPack: CrossFormularyPackPin = {
      ...syntheticPack,
      hasPairwiseCoverage: false,
    };
    const decision = evaluateCrossFormularyMix({
      background: [westernIngredient],
      candidate: [tcmIngredient],
      unexpanded: false,
      pack: uncoveredPack,
    });
    expect(decision).toEqual({
      outcome: "ABSTAIN",
      code: "CROSS_FORMULARY_UNAVAILABLE",
    });
  });
});
