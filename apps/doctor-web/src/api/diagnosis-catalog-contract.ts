export const NHC_DIAGNOSIS_SYSTEM = "urn:ai-clinic:nhc-icd10-clinical:2.0";

export interface DiagnosisCatalogSelection {
  releaseId: string;
  releaseVersion: number;
  sourceSha256: string;
  previewSha256: string;
  datasetVersion: string;
  medicalProfileVersion: number;
  sourceRow: number;
  cosignId: string;
}
export interface DiagnosisCatalogVersion {
  id: string;
  version: number;
  datasetVersion: string;
  sourceSha256: string;
  previewSha256: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}
export interface FormalDiagnosisEntry {
  system: string;
  code: string;
  display: string;
  catalogSelection: DiagnosisCatalogSelection;
}
export interface FormalDiagnosisSearch {
  entries: FormalDiagnosisEntry[];
  releaseId: string;
  datasetVersion: string;
  validUntil: string;
  usableForFormalDiagnosis: true;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha = /^[a-f0-9]{64}$/;
const selectionFields = [
  "releaseId",
  "releaseVersion",
  "sourceSha256",
  "previewSha256",
  "datasetVersion",
  "medicalProfileVersion",
  "sourceRow",
  "cosignId",
] as const;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const positive = (v: unknown): v is number =>
  Number.isInteger(v) && Number(v) > 0;
export function isDiagnosisCatalogSelection(
  v: unknown,
): v is DiagnosisCatalogSelection {
  return (
    object(v) &&
    Object.keys(v).length === selectionFields.length &&
    selectionFields.every((k) => k in v) &&
    text(v.releaseId) &&
    uuid.test(v.releaseId) &&
    positive(v.releaseVersion) &&
    text(v.sourceSha256) &&
    sha.test(v.sourceSha256) &&
    text(v.previewSha256) &&
    sha.test(v.previewSha256) &&
    text(v.datasetVersion) &&
    positive(v.medicalProfileVersion) &&
    positive(v.sourceRow) &&
    v.sourceRow >= 2 &&
    v.sourceRow <= 50001 &&
    text(v.cosignId) &&
    uuid.test(v.cosignId)
  );
}
export function sameDiagnosisCatalogSelection(
  a: DiagnosisCatalogSelection,
  b: unknown,
): boolean {
  return (
    isDiagnosisCatalogSelection(b) &&
    selectionFields.every((k) => a[k] === b[k])
  );
}
export function isDiagnosisCatalogVersion(
  v: unknown,
): v is DiagnosisCatalogVersion {
  return (
    object(v) &&
    text(v.id) &&
    uuid.test(v.id) &&
    positive(v.version) &&
    text(v.datasetVersion) &&
    text(v.sourceSha256) &&
    sha.test(v.sourceSha256) &&
    text(v.previewSha256) &&
    sha.test(v.previewSha256) &&
    ["DRAFT", "APPROVED", "REJECTED"].includes(String(v.reviewStatus)) &&
    v.status === "STAGED" &&
    v.usableForFormalDiagnosis === false
  );
}
export function isFormalDiagnosisSearch(
  v: unknown,
  release: DiagnosisCatalogVersion,
): v is FormalDiagnosisSearch {
  return (
    object(v) &&
    v.usableForFormalDiagnosis === true &&
    v.releaseId === release.id &&
    v.datasetVersion === release.datasetVersion &&
    text(v.validUntil) &&
    Number.isFinite(Date.parse(v.validUntil)) &&
    Array.isArray(v.entries) &&
    v.entries.length <= 50 &&
    v.entries.every(
      (e) =>
        object(e) &&
        e.system === NHC_DIAGNOSIS_SYSTEM &&
        text(e.code) &&
        text(e.display) &&
        isDiagnosisCatalogSelection(e.catalogSelection) &&
        e.catalogSelection.releaseId === release.id &&
        e.catalogSelection.releaseVersion === release.version &&
        e.catalogSelection.sourceSha256 === release.sourceSha256 &&
        e.catalogSelection.previewSha256 === release.previewSha256 &&
        e.catalogSelection.datasetVersion === release.datasetVersion,
    )
  );
}
