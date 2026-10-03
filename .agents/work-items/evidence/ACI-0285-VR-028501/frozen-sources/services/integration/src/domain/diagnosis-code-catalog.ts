import { AppError } from "../errors.js";
import {
  assertDiagnosisSystemAllowed,
  FHIR_ICD10_SYSTEM,
  NHC_ICD10_CLINICAL_SYSTEM,
  TCM_GB_T_15657_SYSTEM,
  type ClinicMedicalProfileView,
} from "./clinic-medical-profile.js";

export const SYNTHETIC_GBT_15657_SYSTEM =
  "urn:ai-clinic:synthetic-gbt-15657:test";

export const WESTERN_ICD10_CATALOG_ID = "clinic.p0.icd10-common.v1";
export const WESTERN_ICD10_CATALOG_VERSION = "1";
export const GBT_15657_CATALOG_ID = "clinic.p0.gbt-15657.v1";
export const GBT_15657_CATALOG_VERSION = "0";

export const gbtCatalogUnavailableBanner =
  "GB/T 15657 正式病证目录尚未导入。该系统的正式诊断签署入口已停用。请使用纸质或手工病历保持连续性，系统不会把合成夹具写成法定诊断。";

export interface DiagnosisCatalogEntry {
  system: string;
  code: string;
  display: string;
  catalogId: string;
  catalogVersion: string;
  current: boolean;
}

export interface DiagnosisCodeCatalog {
  catalogId: string;
  catalogVersion: string;
  available: boolean;
  unavailableReason: string | null;
  entries: readonly DiagnosisCatalogEntry[];
}

const WESTERN_ICD10_ENTRIES: readonly DiagnosisCatalogEntry[] = [
  {
    system: FHIR_ICD10_SYSTEM,
    code: "J06.9",
    display: "急性上呼吸道感染",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "K05.0",
    display: "急性牙龈炎",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "K05.2",
    display: "急性智齿冠周炎",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "K08.8",
    display: "牙痛",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "I10",
    display: "原发性高血压",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "E11.9",
    display: "2型糖尿病",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "M10.9",
    display: "痛风",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "K29.7",
    display: "胃炎",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
  {
    system: FHIR_ICD10_SYSTEM,
    code: "J20.9",
    display: "急性支气管炎",
    catalogId: WESTERN_ICD10_CATALOG_ID,
    catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
    current: true,
  },
];

const EMPTY_GBT_CATALOG: DiagnosisCodeCatalog = {
  catalogId: GBT_15657_CATALOG_ID,
  catalogVersion: GBT_15657_CATALOG_VERSION,
  available: false,
  unavailableReason: gbtCatalogUnavailableBanner,
  entries: [],
};

const WESTERN_ICD10_CATALOG: DiagnosisCodeCatalog = {
  catalogId: WESTERN_ICD10_CATALOG_ID,
  catalogVersion: WESTERN_ICD10_CATALOG_VERSION,
  available: true,
  unavailableReason: null,
  entries: WESTERN_ICD10_ENTRIES,
};

export function isSyntheticDiagnosisCode(code: string): boolean {
  return code.trim().toUpperCase().startsWith("SYN-");
}

export function diagnosisCodeCatalogForSystem(
  system: string,
): DiagnosisCodeCatalog {
  if (
    system === TCM_GB_T_15657_SYSTEM ||
    system === SYNTHETIC_GBT_15657_SYSTEM
  ) {
    return EMPTY_GBT_CATALOG;
  }
  if (system === FHIR_ICD10_SYSTEM || system === NHC_ICD10_CLINICAL_SYSTEM) {
    return WESTERN_ICD10_CATALOG;
  }
  return {
    catalogId: "unknown",
    catalogVersion: "0",
    available: false,
    unavailableReason: "该诊断编码系统没有受控现行目录，不能正式签署。",
    entries: [],
  };
}

export function authorizedDiagnosisEntriesForProfile(
  view: ClinicMedicalProfileView,
): DiagnosisCatalogEntry[] {
  const allowed = new Set(view.diagnosisSystems);
  const seen = new Set<string>();
  const entries: DiagnosisCatalogEntry[] = [];
  for (const system of allowed) {
    const catalog = diagnosisCodeCatalogForSystem(system);
    if (!catalog.available) {
      continue;
    }
    for (const entry of catalog.entries) {
      if (!entry.current) continue;
      const key = `${system}:${entry.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        ...entry,
        system,
      });
    }
  }
  return entries;
}

export function formalDiagnosisSigningState(view: ClinicMedicalProfileView): {
  enabled: boolean;
  unavailableReason: string | null;
} {
  const entries = authorizedDiagnosisEntriesForProfile(view);
  if (entries.length > 0) {
    return { enabled: true, unavailableReason: null };
  }
  const gbtEnabled = view.diagnosisSystems.includes(TCM_GB_T_15657_SYSTEM);
  return {
    enabled: false,
    unavailableReason: gbtEnabled
      ? gbtCatalogUnavailableBanner
      : "当前诊所没有可签署的受控诊断目录。请使用纸质或手工病历保持连续性。",
  };
}

export function assertDiagnosisCodingAllowed(input: {
  view: ClinicMedicalProfileView;
  system: string;
  code: string;
}): void {
  assertDiagnosisSystemAllowed({
    view: input.view,
    system: input.system,
  });
  if (
    input.system === SYNTHETIC_GBT_15657_SYSTEM ||
    isSyntheticDiagnosisCode(input.code)
  ) {
    throw new AppError(
      409,
      "DIAGNOSIS_CODE_NOT_IN_CATALOG",
      "合成诊断编码不能写入正式临床诊断。未创建 Condition。",
      false,
    );
  }
  const catalog = diagnosisCodeCatalogForSystem(input.system);
  if (!catalog.available) {
    throw new AppError(
      409,
      "DIAGNOSIS_CATALOG_UNAVAILABLE",
      catalog.unavailableReason ?? gbtCatalogUnavailableBanner,
      false,
    );
  }
  const found = catalog.entries.find(
    (entry) =>
      entry.current &&
      entry.code === input.code &&
      (entry.system === input.system ||
        ((input.system === FHIR_ICD10_SYSTEM ||
          input.system === NHC_ICD10_CLINICAL_SYSTEM) &&
          (entry.system === FHIR_ICD10_SYSTEM ||
            entry.system === NHC_ICD10_CLINICAL_SYSTEM))),
  );
  if (!found) {
    throw new AppError(
      409,
      "DIAGNOSIS_CODE_NOT_IN_CATALOG",
      "诊断编码不在当前受控现行目录中，未写入临床诊断。",
      false,
    );
  }
}
