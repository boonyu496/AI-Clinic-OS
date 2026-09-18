import type { ClinicMedicalProfileView } from "../api/clinic-api";

export const FHIR_ICD10_SYSTEM = "http://hl7.org/fhir/sid/icd-10";
export const TCM_GB_T_15657_SYSTEM = "urn:cn:gb-t-15657:2021";
export const SYNTHETIC_GBT_15657_SYSTEM =
  "urn:ai-clinic:synthetic-gbt-15657:test";

export const gbtCatalogUnavailableBanner =
  "GB/T 15657 正式病证目录尚未导入。该系统的正式诊断签署入口已停用。请使用纸质或手工病历保持连续性，系统不会把合成夹具写成法定诊断。";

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
    system: SYNTHETIC_GBT_15657_SYSTEM,
    confirmable: false,
  },
  {
    code: "SYN-TCM-COUGH",
    display: "咳嗽病（合成夹具，非正式国标导入）",
    system: SYNTHETIC_GBT_15657_SYSTEM,
    confirmable: false,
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
  if (!profile || !profile.configured) {
    return western;
  }
  if (profile.medicineType === "TCM") {
    return [];
  }
  if (profile.medicineType === "WESTERN") {
    return western;
  }
  return western;
}

export function formalDiagnosisSigningEnabled(
  profile: ClinicMedicalProfileView | undefined,
): boolean {
  return diagnosisCatalogFor(profile).length > 0;
}

export function diagnosisUnavailableReason(
  profile: ClinicMedicalProfileView | undefined,
): string | null {
  if (formalDiagnosisSigningEnabled(profile)) {
    return null;
  }
  if (profile?.configured && profile.medicineType === "TCM") {
    return gbtCatalogUnavailableBanner;
  }
  if (
    profile?.configured &&
    profile.diagnosisSystems.includes(TCM_GB_T_15657_SYSTEM)
  ) {
    return gbtCatalogUnavailableBanner;
  }
  return "当前没有可签署的受控诊断目录。请使用纸质或手工病历保持连续性。";
}

export function diagnosisPanelTitle(
  profile: ClinicMedicalProfileView | undefined,
): string {
  if (!profile || !profile.configured) {
    return "本次就诊临床诊断 (ICD-10)";
  }
  if (profile.medicineType === "TCM") {
    return "本次就诊临床诊断（GB/T 正式目录未导入，签署入口已停用）";
  }
  if (profile.medicineType === "WESTERN") {
    return "本次就诊临床诊断 (ICD-10)";
  }
  return "本次就诊临床诊断（中西医编码；GB/T 签署未开放）";
}

export const clinicMedicineTypeLabels: Record<
  NonNullable<ClinicMedicalProfileView["medicineType"]>,
  string
> = {
  WESTERN: "西医诊所",
  TCM: "中医诊所",
  INTEGRATED: "中西医结合诊所",
};
