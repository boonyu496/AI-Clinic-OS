import { createHash } from "node:crypto";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import {
  evaluateKnowledgeChildScope,
  evaluateKnowledgeContentUniqueness,
  evaluateKnowledgeReleaseScope,
} from "./knowledge-reference-scope.js";
import type {
  KnowledgeIngestionAuditRecord,
  KnowledgeReferenceReleaseRecord,
  KnowledgeWesternIngestionFailureCode,
} from "./knowledge-western-ingestion.js";
import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  isKnowledgeCatalogUuid,
  westernKnowledgeFixtureImporterRole,
} from "./knowledge-western-ingestion.js";

export {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  isKnowledgeCatalogUuid,
  westernKnowledgeFixtureImporterRole,
};

export const tcmKnowledgeIdNamespace = "a18f4c3e-6b27-5d90-9c41-2e7d5b80f316";
export const tcmKnowledgeSyntheticDatasetId = "tcm-2026-synthetic";
export const tcmKnowledgeGeneratedBy =
  "tools/knowledge-ingestion/scripts/import_tcm_reference.py";
export const tcmKnowledgeSyntheticClassicText = "合成示范原文，非古籍全文。";

export const tcmKnowledgeWp22Allowlist = {
  tenantIds: ["ten_a"],
  clinicIds: ["cli_a", "cli_b"],
  actorIds: ["importer@host"],
} as const;

function uuidToBytes(value: string): Buffer {
  return Buffer.from(value.replaceAll("-", ""), "hex");
}

function uuidV5(namespace: string, name: string): string {
  const digest = createHash("sha1")
    .update(uuidToBytes(namespace))
    .update(name)
    .digest()
    .subarray(0, 16);
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = digest.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function stableTcmSourceIdentityId(kind: string, code: string): string {
  return uuidV5(tcmKnowledgeIdNamespace, `${kind}:${code}`);
}

export function tcmKnowledgeRowId(input: {
  tenantId: string;
  clinicId: string;
  releaseId: string;
  kind: string;
  code: string;
}): string {
  return uuidV5(
    tcmKnowledgeIdNamespace,
    `row:${input.tenantId}:${input.clinicId}:${input.releaseId}:${input.kind}:${input.code}`,
  );
}

export interface TcmHerbCatalogRow {
  herbCode: string;
  genericName: string;
  sourceIdentityId: string;
  pinyin: string | null;
  tcmCategory: string | null;
  tcmNature: string | null;
  tcmFlavor: string[] | null;
  tcmMeridians: string[] | null;
  tcmToxicity: string | null;
}

export interface TcmFormulaCatalogRow {
  formulaCode: string;
  formulaName: string;
  sourceIdentityId: string;
  formulaPinyin: string | null;
  sourceType: "CLASSIC";
  sourceBook: string | null;
  composition: Array<{ herbCode: string; role: string }>;
}

export interface TcmClassicCatalogRow {
  textCode: string;
  sourceIdentityId: string;
  bookTitle: string;
  bookAuthor: string | null;
  bookDynasty: string | null;
  chapterTitle: string;
  chapterNumber: number;
  originalText: string;
}

export interface TcmDiagnosisCatalogRow {
  code: string;
  sourceIdentityId: string;
  display: string;
  codeType: "DISEASE";
  codeSystem: string;
  categoryLevel: number;
}

export interface TcmAcupointCatalogRow {
  code: string;
  sourceIdentityId: string;
  chineseName: string;
  pinyin: string | null;
  meridianCode: string;
  meridianName: string | null;
}

export const tcmKnowledgeWp22HerbCatalog: readonly TcmHerbCatalogRow[] = [
  {
    herbCode: "HERB-001",
    genericName: "合成示范饮片",
    sourceIdentityId: "ce531346-d544-558e-b177-befc4ebf56e7",
    pinyin: "hechengshifanyinpian",
    tcmCategory: "解表药",
    tcmNature: "温",
    tcmFlavor: ["辛"],
    tcmMeridians: ["肺"],
    tcmToxicity: "无毒",
  },
];

export const tcmKnowledgeWp22FormulaCatalog: readonly TcmFormulaCatalogRow[] = [
  {
    formulaCode: "FORM-001",
    formulaName: "合成示范方",
    sourceIdentityId: "303073ba-d5f2-5378-a5c2-f6cd55dfc515",
    formulaPinyin: "hechengshifanfang",
    sourceType: "CLASSIC",
    sourceBook: "合成示范典籍",
    composition: [{ herbCode: "HERB-001", role: "JUN" }],
  },
];

export const tcmKnowledgeWp22ClassicCatalog: readonly TcmClassicCatalogRow[] = [
  {
    textCode: "TEXT-001",
    sourceIdentityId: "3c483d3a-02ac-5f37-a378-dcc71a96a392",
    bookTitle: "合成示范内经",
    bookAuthor: "SYNTHETIC",
    bookDynasty: "合成",
    chapterTitle: "合成示范篇",
    chapterNumber: 1,
    originalText: tcmKnowledgeSyntheticClassicText,
  },
];

export const tcmKnowledgeWp22DiagnosisCatalog: readonly TcmDiagnosisCatalogRow[] =
  [
    {
      code: "DX-001",
      sourceIdentityId: "41b04d55-3da5-5505-bc97-1fbc1da3447d",
      display: "合成示范病",
      codeType: "DISEASE",
      codeSystem: "urn:ai-clinic:synthetic-gbt-15657:test",
      categoryLevel: 1,
    },
  ];

export const tcmKnowledgeWp22AcupointCatalog: readonly TcmAcupointCatalogRow[] =
  [
    {
      code: "AP-001",
      sourceIdentityId: "9be14772-b027-55eb-8256-53638ee7c73e",
      chineseName: "合成示范穴",
      pinyin: "hechengshifanxue",
      meridianCode: "SYN",
      meridianName: "合成经",
    },
  ];

export interface KnowledgeHerbRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  drugType: "TCM_HERB";
  genericName: string;
  pinyin: string | null;
  aliases: string[] | null;
  nedlCode: string;
  tcmCategory: string | null;
  tcmNature: string | null;
  tcmFlavor: string[] | null;
  tcmMeridians: string[] | null;
  tcmToxicity: string | null;
  dataSource: "TCM_DB_SYNTHETIC" | "OFFICIAL_PUBLIC_NOTICE";
  indications?: string | null;
  tcmPattern?: string | null;
  sourceLocator?: string | null;
  dosageForm?: string | null;
  strength?: string | null;
  releaseVersionLabel?: string;
  releaseContentSha256?: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  isPatientRecord: false;
}

export interface KnowledgeTcmFormulaRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  formulaCode: string;
  formulaName: string;
  formulaPinyin: string | null;
  aliases: string[];
  sourceType: "CLASSIC" | "OFFICIAL" | "SCHOOL" | "CLINIC";
  sourceBook: string | null;
  sourceChapter: string | null;
  composition: Array<{
    herbCode: string;
    role: string;
    sourceReleaseId?: string;
    sourceRowId?: string;
    sourceVersionLabel?: string;
    amountG?: string;
    processing?: string;
  }>;
  functions: string | null;
  indications: string | null;
  tcmPattern: string | null;
  copyrightStatus:
    | "SYNTHETIC_TEST_ONLY"
    | "FIRST_PARTY_CLINIC_AUTHORED"
    | "OFFICIAL_PUBLIC_NOTICE";
  releaseVersionLabel?: string;
  releaseContentSha256?: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}

export interface KnowledgeClassicTextRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  textCode: string;
  bookTitle: string;
  bookAuthor: string | null;
  bookDynasty: string | null;
  chapterTitle: string;
  chapterNumber: number | null;
  contentLayer: "CLASSIC_ORIGINAL";
  originalText: string;
  relatedDiseases: null;
  relatedPatterns: null;
  relatedFormulas: null;
  relatedHerbs: null;
  copyrightStatus: "SYNTHETIC_TEST_ONLY";
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}

export interface KnowledgeTcmDiagnosisCodeRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  codeSystem: string;
  code: string;
  display: string;
  codeType: "DISEASE" | "SYNDROME" | "TREATMENT";
  parentCode: null;
  categoryLevel: number;
  icd10Mappings: null;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}

export interface KnowledgeAcupointRecord {
  id: string;
  releaseId: string;
  tenantId: string;
  clinicId: string;
  code: string;
  chineseName: string;
  pinyin: string | null;
  meridianCode: string;
  meridianName: string | null;
  location: null;
  indications: null;
  contraindications: null;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
}

export type KnowledgeTcmIngestionFailureCode =
  | KnowledgeWesternIngestionFailureCode
  | "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN";

export interface StageTcmKnowledgeCommand {
  releaseId: string;
  auditId: string;
  tenantId: string;
  clinicId: string;
  datasetId: string;
  sourceKind: string;
  title: string;
  publisher: string;
  versionLabel: string;
  licenseKind: "SYNTHETIC_TEST_ONLY";
  actorId: string;
  actorRole: string;
  correlationId: string;
  importedAt: string;
  requestedReviewStatus?: string | undefined;
  requestedReleaseStatus?: string | undefined;
  liveClone?: boolean;
  herbs: KnowledgeHerbRecord[];
  formulas: KnowledgeTcmFormulaRecord[];
  classicTexts: KnowledgeClassicTextRecord[];
  diagnosisCodes: KnowledgeTcmDiagnosisCodeRecord[];
  acupoints: KnowledgeAcupointRecord[];
  existingContent: Array<{
    tenantId: string;
    clinicId: string;
    contentSha256: string;
  }>;
}

export type StageTcmKnowledgeResult =
  | {
      ok: true;
      release: KnowledgeReferenceReleaseRecord;
      herbs: KnowledgeHerbRecord[];
      formulas: KnowledgeTcmFormulaRecord[];
      classicTexts: KnowledgeClassicTextRecord[];
      diagnosisCodes: KnowledgeTcmDiagnosisCodeRecord[];
      acupoints: KnowledgeAcupointRecord[];
      audit: KnowledgeIngestionAuditRecord;
    }
  | {
      ok: false;
      code: KnowledgeTcmIngestionFailureCode;
      message: string;
      audit: KnowledgeIngestionAuditRecord;
    };

function failed(
  command: StageTcmKnowledgeCommand,
  code: KnowledgeTcmIngestionFailureCode,
  message: string,
): Extract<StageTcmKnowledgeResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      releaseId: command.releaseId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: code,
      recordedAt: command.importedAt,
    },
  };
}

function sameStringList(
  left: string[] | null,
  right: string[] | null,
): boolean {
  const a = left ?? [];
  const b = right ?? [];
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function findTcmHerbCatalogRow(
  herb: KnowledgeHerbRecord,
): TcmHerbCatalogRow | undefined {
  return tcmKnowledgeWp22HerbCatalog.find(
    (row) =>
      row.herbCode === herb.nedlCode &&
      row.genericName === herb.genericName &&
      row.sourceIdentityId ===
        stableTcmSourceIdentityId("herb", herb.nedlCode) &&
      (row.pinyin ?? null) === (herb.pinyin ?? null) &&
      (row.tcmCategory ?? null) === (herb.tcmCategory ?? null) &&
      (row.tcmNature ?? null) === (herb.tcmNature ?? null) &&
      sameStringList(row.tcmFlavor, herb.tcmFlavor) &&
      sameStringList(row.tcmMeridians, herb.tcmMeridians) &&
      (row.tcmToxicity ?? null) === (herb.tcmToxicity ?? null),
  );
}

export function stageTcmKnowledgeRelease(
  command: StageTcmKnowledgeCommand,
): StageTcmKnowledgeResult {
  if (command.liveClone) {
    return failed(
      command,
      "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      "WP-2.2 拒绝 live GitHub clone 或官方 GB/T 拉取。",
    );
  }
  if (
    command.requestedReviewStatus &&
    command.requestedReviewStatus !== "DRAFT"
  ) {
    return failed(
      command,
      "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      "导入行必须保持 DRAFT。",
    );
  }
  if (
    command.requestedReleaseStatus &&
    command.requestedReleaseStatus !== "STAGED"
  ) {
    return failed(
      command,
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      "导入批次必须保持 STAGED。",
    );
  }
  const scope = evaluateKnowledgeReleaseScope({
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    visibility: "CLINIC_SCOPED",
    sourceKind: command.sourceKind,
  });
  if (!scope.ok) {
    return failed(
      command,
      scope.code as KnowledgeTcmIngestionFailureCode,
      scope.message,
    );
  }
  const rowCount =
    command.herbs.length +
    command.formulas.length +
    command.classicTexts.length +
    command.diagnosisCodes.length +
    command.acupoints.length;
  if (rowCount === 0) {
    return failed(command, "KNOWLEDGE_EMPTY_RELEASE", "中医导入批次不得为空。");
  }
  const herbCodes = new Set(command.herbs.map((herb) => herb.nedlCode));
  for (const herb of command.herbs) {
    const child = evaluateKnowledgeChildScope({
      release: { tenantId: command.tenantId, clinicId: command.clinicId },
      tenantId: herb.tenantId,
      clinicId: herb.clinicId,
    });
    if (!child.ok) {
      return failed(
        command,
        child.code as KnowledgeTcmIngestionFailureCode,
        child.message,
      );
    }
    if (herb.drugType !== "TCM_HERB") {
      return failed(
        command,
        "KNOWLEDGE_ROW_INVALID",
        "WP-2.2 饮片必须是 TCM_HERB。",
      );
    }
    if (!findTcmHerbCatalogRow(herb)) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        `饮片 ${herb.nedlCode} 不是已登记的 WP-2.2 夹具行。`,
      );
    }
  }
  for (const formula of command.formulas) {
    const catalog = tcmKnowledgeWp22FormulaCatalog.find(
      (row) => row.formulaCode === formula.formulaCode,
    );
    if (
      !catalog ||
      catalog.formulaName !== formula.formulaName ||
      JSON.stringify(catalog.composition) !==
        JSON.stringify(formula.composition)
    ) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        `方剂 ${formula.formulaCode} 不是已登记的 WP-2.2 夹具行。`,
      );
    }
    for (const part of formula.composition) {
      if (!herbCodes.has(part.herbCode)) {
        return failed(
          command,
          "KNOWLEDGE_AMBIGUOUS_IDENTITY",
          `方剂引用了本批次不存在的饮片 ${part.herbCode}。`,
        );
      }
    }
  }
  for (const text of command.classicTexts) {
    if (text.originalText !== tcmKnowledgeSyntheticClassicText) {
      return failed(
        command,
        "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        "经典原文只允许合成示范标记，不得写入古籍全文。",
      );
    }
    const catalog = tcmKnowledgeWp22ClassicCatalog.find(
      (row) =>
        row.textCode === text.textCode &&
        row.bookTitle === text.bookTitle &&
        row.chapterTitle === text.chapterTitle &&
        row.originalText === text.originalText,
    );
    if (!catalog) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        "经典条目不是已登记的 WP-2.2 夹具行。",
      );
    }
  }
  for (const diagnosis of command.diagnosisCodes) {
    const catalog = tcmKnowledgeWp22DiagnosisCatalog.find(
      (row) =>
        row.code === diagnosis.code &&
        row.display === diagnosis.display &&
        row.codeSystem === diagnosis.codeSystem,
    );
    if (!catalog) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        `病证编码 ${diagnosis.code} 不是已登记的合成夹具行。`,
      );
    }
  }
  for (const point of command.acupoints) {
    if (point.location || point.indications || point.contraindications) {
      return failed(
        command,
        "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        "穴位不得写入部位或主治正文。",
      );
    }
    const catalog = tcmKnowledgeWp22AcupointCatalog.find(
      (row) => row.code === point.code && row.chineseName === point.chineseName,
    );
    if (!catalog) {
      return failed(
        command,
        "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        `穴位 ${point.code} 不是已登记的合成夹具行。`,
      );
    }
  }

  const contentSha256 = hashCanonicalJson({
    datasetId: command.datasetId,
    sourceKind: command.sourceKind,
    licenseKind: command.licenseKind,
    herbs: command.herbs,
    formulas: command.formulas,
    classicTexts: command.classicTexts,
    diagnosisCodes: command.diagnosisCodes,
    acupoints: command.acupoints,
  });
  const uniqueness = evaluateKnowledgeContentUniqueness({
    existing: command.existingContent,
    next: {
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      contentSha256,
    },
  });
  if (!uniqueness.ok) {
    return failed(
      command,
      uniqueness.code as KnowledgeTcmIngestionFailureCode,
      uniqueness.message,
    );
  }

  const release: KnowledgeReferenceReleaseRecord = {
    id: command.releaseId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    datasetId: command.datasetId,
    sourceKind: command.sourceKind,
    title: command.title,
    publisher: command.publisher,
    versionLabel: command.versionLabel,
    licenseKind: command.licenseKind,
    sourceUrl: null,
    sourceRevision: null,
    contentSha256,
    rowCount,
    status: "STAGED",
    reviewStatus: "DRAFT",
    importedBy: command.actorId,
    importedAt: command.importedAt,
    isPatientRecord: false,
  };
  return {
    ok: true,
    release,
    herbs: command.herbs,
    formulas: command.formulas,
    classicTexts: command.classicTexts,
    diagnosisCodes: command.diagnosisCodes,
    acupoints: command.acupoints,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId: command.releaseId,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.datasetId,
      contentSha256,
      rowCount,
      failureCode: null,
      recordedAt: command.importedAt,
    },
  };
}
