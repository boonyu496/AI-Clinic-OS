import type { DrugIndication } from "./knowledge-drug-instruction.js";
import {
  FHIR_ICD10_SYSTEM,
  NHC_ICD10_CLINICAL_SYSTEM,
} from "./clinic-medical-profile.js";
import type {
  PrescriptionSafetyEvaluation,
  PrescriptionSafetyLine,
} from "./prescription-safety.js";

export const ADULT_DOSAGE_MIN_AGE_YEARS = 18;

export type IndicationMatchOutcome = "MATCH" | "ABSTAIN";
export type AdultDosageOutcome = "ALLOW" | "ABSTAIN";

export interface IndicationMatchResult {
  outcome: IndicationMatchOutcome;
  code: string;
  message: string;
}

export interface AdultDosageApplicability {
  outcome: AdultDosageOutcome;
  code: string;
  message: string;
}

function normalizeIcd(code: string): string {
  return code.trim().toUpperCase();
}

function icdToken(code: string): string {
  return normalizeIcd(code).replaceAll(".", "");
}

export function indicationCodeCoversDiagnosis(
  indicationCode: string,
  diagnosisCode: string,
): boolean {
  const indication = icdToken(indicationCode);
  const diagnosis = icdToken(diagnosisCode);
  if (indication.length < 3 || diagnosis.length < 3) {
    return false;
  }
  return diagnosis === indication || diagnosis.startsWith(indication);
}

const APPROVED_ICD10_SYSTEMS = new Set([
  FHIR_ICD10_SYSTEM,
  NHC_ICD10_CLINICAL_SYSTEM,
]);

export function isApprovedIcd10System(system: string): boolean {
  return APPROVED_ICD10_SYSTEMS.has(system);
}

export function matchInstructionIndications(input: {
  confirmedDiagnoses: readonly { system: string; code: string }[];
  indications: readonly DrugIndication[];
}): IndicationMatchResult {
  const instructionCodes = input.indications
    .map((item) => item.icd10Code)
    .filter(
      (code): code is string =>
        typeof code === "string" && code.trim().length > 0,
    )
    .map(normalizeIcd);

  if (instructionCodes.length === 0) {
    return {
      outcome: "ABSTAIN",
      code: "INDICATION_CODE_NOT_ESTABLISHED",
      message:
        "已审核说明书未提供可核对的适应证 ICD 编码。药名检索命中不是处方适应证证据。",
    };
  }

  const diagnoses = input.confirmedDiagnoses.filter(
    (item) =>
      isApprovedIcd10System(item.system) && item.code.trim().length > 0,
  );
  const matched = instructionCodes.filter((code) =>
    diagnoses.some((item) =>
      indicationCodeCoversDiagnosis(code, item.code),
    ),
  );
  if (matched.length === 0) {
    return {
      outcome: "ABSTAIN",
      code: "INDICATION_NOT_MATCHED",
      message:
        "已确认诊断与已审核说明书适应证 ICD 无法匹配，不能点选写入草稿。",
    };
  }

  return {
    outcome: "MATCH",
    code: "INDICATION_MATCH",
    message: `已确认诊断与说明书适应证匹配：${matched.join("、")}。`,
  };
}

export function adultDosageAppliesToPatient(input: {
  ageYears?: number;
}): AdultDosageApplicability {
  if (
    input.ageYears === undefined ||
    input.ageYears < ADULT_DOSAGE_MIN_AGE_YEARS
  ) {
    return {
      outcome: "ABSTAIN",
      code: "PEDIATRIC_DOSAGE_NOT_ESTABLISHED",
      message:
        "年龄未建立或属于儿科。不得套用成人用法写入草稿，请医生手工指定用法。",
    };
  }
  return {
    outcome: "ALLOW",
    code: "ADULT_DOSAGE_APPLICABLE",
    message: "年龄已建立且适用成人用法。",
  };
}

export type DraftSafetyLine = Pick<
  PrescriptionSafetyLine,
  "lineId" | "drugCode" | "allergenCodes"
> &
  Partial<
    Pick<
      PrescriptionSafetyLine,
      "doseAmount" | "doseUnit" | "route" | "frequency" | "durationDays"
    >
  >;

function toSafetyLine(line: DraftSafetyLine): PrescriptionSafetyLine {
  return {
    lineId: line.lineId,
    drugCode: line.drugCode,
    allergenCodes: line.allergenCodes,
    ...(line.doseAmount !== undefined ? { doseAmount: line.doseAmount } : {}),
    ...(line.doseUnit !== undefined ? { doseUnit: line.doseUnit } : {}),
    ...(line.route !== undefined ? { route: line.route } : {}),
    ...(line.frequency !== undefined ? { frequency: line.frequency } : {}),
    ...(line.durationDays !== undefined
      ? { durationDays: line.durationDays }
      : {}),
  };
}

export function assembleWholePrescriptionSafetyLines(input: {
  draftLines: readonly DraftSafetyLine[];
  candidateLine: PrescriptionSafetyLine;
}): PrescriptionSafetyLine[] {
  const draftLines = input.draftLines
    .filter((line) => line.lineId !== input.candidateLine.lineId)
    .map(toSafetyLine);
  return [...draftLines, toSafetyLine(input.candidateLine)];
}

export function decideApplyWholePrescription(
  evaluation: PrescriptionSafetyEvaluation,
): { allowWrite: boolean; code: string; message: string } {
  if (evaluation.overallOutcome === "BLOCKED") {
    return {
      allowWrite: false,
      code: "WHOLE_PRESCRIPTION_BLOCKED",
      message: "整方安全检查已阻断，不能把该候选写入处方草稿。",
    };
  }
  return {
    allowWrite: true,
    code: "WHOLE_PRESCRIPTION_WRITABLE",
    message: "整方安全检查未阻断，允许写入处方草稿（非正式）。",
  };
}
