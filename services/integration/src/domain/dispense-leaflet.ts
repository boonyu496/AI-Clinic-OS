export const licensedLeafletLicenseKinds = [
  "SYNTHETIC_TEST_ONLY",
  "FIRST_PARTY_LICENSED",
] as const;

export type LicensedLeafletLicenseKind =
  (typeof licensedLeafletLicenseKinds)[number];

export const dispenseLeafletCopy = {
  leafletAction: "查看合规说明书",
  leafletUnavailable:
    "当前药品没有已授权的说明书摘要。系统不会编造说明书内容。",
  leafletNotPatientRecord: "说明书摘要属于知识层，不是患者病历。",
  unsignedCannotView: "未签署处方不能展示发药说明书。",
  aiDraftCannotView: "AI 处方候选不能展示发药说明书。",
  adminCannotView: "诊所管理员不能查看发药说明书。",
  aiCannotView: "AI 不能查看发药说明书。",
} as const;

export interface LicensedDrugLeafletSummary {
  available: true;
  drugCode: string;
  title: string;
  licenseKind: LicensedLeafletLicenseKind;
  sourceName: string;
  sourceVersion: string;
  sourceDocumentId: string;
  publisher: string;
  publicationDate: string | null;
  applicability: string;
  sourceUrl: string | null;
  archiveReference: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  reviewer: string | null;
  retrievedAt: string;
  usageSummary: string;
  contraindicationSummary: string;
  cautionSummary: string;
  storageSummary?: string;
  isPatientRecord: false;
}

export interface LicensedDrugLeafletAbstention {
  available: false;
  drugCode: string;
  code: "LEAFLET_NOT_LICENSED" | "LEAFLET_SOURCE_UNAVAILABLE";
  message: string;
  isPatientRecord: false;
}

export type LicensedDrugLeafletView =
  LicensedDrugLeafletSummary | LicensedDrugLeafletAbstention;

export interface LicensedDrugLeafletLookup {
  tenantId: string;
  clinicId: string;
  drugCode: string;
}

export interface LicensedDrugLeafletProvider {
  readLeaflet(
    lookup: LicensedDrugLeafletLookup,
  ): Promise<LicensedDrugLeafletView>;
}

export function leafletIsNotPatientRecord(
  view: LicensedDrugLeafletView,
): boolean {
  return view.isPatientRecord === false;
}
