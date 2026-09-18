import type { ClinicMedicalProfileView } from "../api/clinic-api";

export const FHIR_ICD10_SYSTEM = "http://hl7.org/fhir/sid/icd-10";
export const TCM_GB_T_15657_SYSTEM = "urn:cn:gb-t-15657:2021";

export const westernCommonDiagnoses = [
  { code: "J06.9", display: "急性上呼吸道感染", system: FHIR_ICD10_SYSTEM },
  { code: "I10", display: "原发性高血压", system: FHIR_ICD10_SYSTEM },
  { code: "E11.9", display: "2型糖尿病", system: FHIR_ICD10_SYSTEM },
  { code: "M10.9", display: "痛风", system: FHIR_ICD10_SYSTEM },
  { code: "K29.7", display: "胃炎", system: FHIR_ICD10_SYSTEM },
  { code: "J20.9", display: "急性支气管炎", system: FHIR_ICD10_SYSTEM },
] as const;

export const tcmSyntheticDiagnoses = [
  {
    code: "SYN-TCM-COLD",
    display: "感冒病（合成夹具，非正式国标导入）",
    system: TCM_GB_T_15657_SYSTEM,
  },
  {
    code: "SYN-TCM-COUGH",
    display: "咳嗽病（合成夹具，非正式国标导入）",
    system: TCM_GB_T_15657_SYSTEM,
  },
] as const;

export function acupunctureUiEnabled(
  profile: ClinicMedicalProfileView | undefined,
): boolean {
  if (!profile || !profile.configured) {
    return true;
  }
  return (
    profile.rxModes.includes("ACUPUNCTURE") ||
    profile.rxModes.includes("MOXIBUSTION")
  );
}

export function diagnosisCatalogFor(
  profile: ClinicMedicalProfileView | undefined,
): Array<{ code: string; display: string; system: string; label: string }> {
  const western = westernCommonDiagnoses.map((item) => ({
    ...item,
    label: `${item.display} (ICD-10: ${item.code})`,
  }));
  const tcm = tcmSyntheticDiagnoses.map((item) => ({
    ...item,
    label: `${item.display} (${item.code})`,
  }));
  if (!profile || !profile.configured) {
    return western;
  }
  if (profile.medicineType === "TCM") {
    return tcm;
  }
  if (profile.medicineType === "WESTERN") {
    return western;
  }
  return [...western, ...tcm];
}

export function diagnosisPanelTitle(
  profile: ClinicMedicalProfileView | undefined,
): string {
  if (!profile || !profile.configured) {
    return "本次就诊临床诊断 (ICD-10)";
  }
  if (profile.medicineType === "TCM") {
    return "本次就诊临床诊断（中医病证合成夹具）";
  }
  if (profile.medicineType === "WESTERN") {
    return "本次就诊临床诊断 (ICD-10)";
  }
  return "本次就诊临床诊断（中西医编码）";
}

export const clinicMedicineTypeLabels: Record<
  NonNullable<ClinicMedicalProfileView["medicineType"]>,
  string
> = {
  WESTERN: "西医诊所",
  TCM: "中医诊所",
  INTEGRATED: "中西医结合诊所",
};
