export const NHC_ICD10_CLINICAL_SYSTEM =
  "urn:ai-clinic:nhc-icd10-clinical:2.0";

export interface CatalogDiagnosis {
  code: string;
  display: string;
  system?: string;
  version?: string;
}
