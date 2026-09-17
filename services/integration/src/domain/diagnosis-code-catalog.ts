export const nhcIcd10ClinicalCodingSystem =
  "urn:ai-clinic:nhc-icd10-clinical:2.0";

export const nhcIcd10ClinicalPublisher = "国家卫生健康委统计信息中心";

export const nhcIcd10ClinicalTitle = "疾病分类与代码国家临床版2.0（2022汇总版）";

export const nhcIcd10ClinicalWorkbookSheetName = "2.0（2022汇总版）";

export const diagnosisCodeCatalogLicenseKind =
  "NOT_LICENSED_FOR_REDISTRIBUTION" as const;

export const diagnosisCodeReleaseStatuses = [
  "STAGED",
  "ACTIVE",
  "SUPERSEDED",
  "REVOKED",
] as const;

export type DiagnosisCodeReleaseStatus =
  (typeof diagnosisCodeReleaseStatuses)[number];

export interface DiagnosisCodeItem {
  code: string;
  display: string;
}

export interface DiagnosisCodeRelease {
  id: string;
  publisher: string;
  title: string;
  versionLabel: string;
  codingSystem: string;
  codingVersion: string;
  sourceFilename: string;
  contentSha256: string;
  rowCount: number;
  status: DiagnosisCodeReleaseStatus;
  licenseKind: typeof diagnosisCodeCatalogLicenseKind;
  importedBy: string;
  importedAt: string;
  activatedBy: string | null;
  activatedAt: string | null;
}

export const diagnosisCodeCatalogCopy = {
  notConfigured:
    "尚未启用国家临床版诊断编码目录。可手写名称与编码，系统不会编造 ICD 编码。",
  searchHint:
    "检索现行启用版本的编码与名称。命中结果只辅助编码，不是 AI 诊断，须医生签署后才写入病历。",
  offCatalog:
    "目录未命中。手填名称与编码不是目录命中，也不是 AI 诊断。",
  unavailable: "诊断编码目录暂不可用。可继续手写诊断并签署。",
} as const;

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.xX+*/]{0,62}$/u;

export function normalizeDiagnosisCode(code: string): string {
  return code.trim().toUpperCase();
}

export function parseDiagnosisCodeRow(input: {
  code: string;
  display: string;
}): DiagnosisCodeItem {
  const code = normalizeDiagnosisCode(input.code);
  const display = input.display.replace(/\s+/gu, " ").trim();
  if (!CODE_PATTERN.test(code)) {
    throw new Error("DIAGNOSIS_CODE_INVALID");
  }
  if (display.length < 1 || display.length > 512) {
    throw new Error("DIAGNOSIS_DISPLAY_INVALID");
  }
  return { code, display };
}

export function rankDiagnosisCodeMatches(
  items: readonly DiagnosisCodeItem[],
  query: string,
  limit = 20,
): DiagnosisCodeItem[] {
  const raw = query.trim();
  if (raw.length < 1) return [];
  const needle = raw.toLowerCase();
  const codeNeedle = normalizeDiagnosisCode(raw).toLowerCase();

  return items
    .map((item) => {
      const code = item.code.toLowerCase();
      const display = item.display.toLowerCase();
      let rank = 99;
      if (code === codeNeedle) rank = 0;
      else if (code.startsWith(codeNeedle)) rank = 1;
      else if (item.display === raw) rank = 2;
      else if (display.includes(needle) || code.includes(needle)) rank = 3;
      else return undefined;
      return { item, rank };
    })
    .filter((row): row is { item: DiagnosisCodeItem; rank: number } =>
      Boolean(row),
    )
    .sort((left, right) => {
      if (left.rank !== right.rank) return left.rank - right.rank;
      if (left.item.display.length !== right.item.display.length) {
        return left.item.display.length - right.item.display.length;
      }
      return left.item.code.localeCompare(right.item.code);
    })
    .slice(0, limit)
    .map((row) => row.item);
}

export function publicDiagnosisCodeRelease(release: DiagnosisCodeRelease): {
  id: string;
  publisher: string;
  title: string;
  versionLabel: string;
  codingSystem: string;
  codingVersion: string;
  sourceFilename: string;
  contentSha256: string;
  rowCount: number;
  status: DiagnosisCodeReleaseStatus;
  importedAt: string;
  activatedAt: string | null;
} {
  return {
    id: release.id,
    publisher: release.publisher,
    title: release.title,
    versionLabel: release.versionLabel,
    codingSystem: release.codingSystem,
    codingVersion: release.codingVersion,
    sourceFilename: release.sourceFilename,
    contentSha256: release.contentSha256,
    rowCount: release.rowCount,
    status: release.status,
    importedAt: release.importedAt,
    activatedAt: release.activatedAt,
  };
}
