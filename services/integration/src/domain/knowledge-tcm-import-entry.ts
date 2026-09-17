import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import {
  findTcmHerbCatalogRow,
  stageTcmKnowledgeRelease,
  stableTcmSourceIdentityId,
  tcmKnowledgeGeneratedBy,
  tcmKnowledgeRowId,
  tcmKnowledgeSyntheticClassicText,
  tcmKnowledgeSyntheticDatasetId,
  tcmKnowledgeWp22AcupointCatalog,
  tcmKnowledgeWp22Allowlist,
  tcmKnowledgeWp22ClassicCatalog,
  tcmKnowledgeWp22DiagnosisCatalog,
  tcmKnowledgeWp22FormulaCatalog,
  westernKnowledgeFixtureImporterRole,
  type KnowledgeAcupointRecord,
  type KnowledgeClassicTextRecord,
  type KnowledgeHerbRecord,
  type KnowledgeTcmDiagnosisCodeRecord,
  type KnowledgeTcmFormulaRecord,
  type KnowledgeTcmIngestionFailureCode,
  type StageTcmKnowledgeResult,
} from "./knowledge-tcm-ingestion.js";
import { isKnowledgeCatalogUuid } from "./knowledge-western-ingestion.js";

export interface MergedTcmKnowledgePayload {
  datasetId: string;
  sourceKind: string;
  licenseKind: string;
  reviewStatus?: string;
  releaseStatus?: string;
  persistStatus?: string;
  generatedBy?: string;
  isPatientRecord?: boolean;
  herbs?: Array<Record<string, unknown>>;
  formulas?: Array<Record<string, unknown>>;
  classicTexts?: Array<Record<string, unknown>>;
  diagnosisCodes?: Array<Record<string, unknown>>;
  acupoints?: Array<Record<string, unknown>>;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveTcmKnowledgeImportAuthority(input: {
  env: NodeJS.ProcessEnv;
  claimedTenantId?: string;
  claimedClinicId?: string;
  claimedActorId?: string;
  claimedActorRole?: string;
}):
  | {
      ok: true;
      tenantId: string;
      clinicId: string;
      actorId: string;
      actorRole: typeof westernKnowledgeFixtureImporterRole;
    }
  | { ok: false; code: KnowledgeTcmIngestionFailureCode; message: string } {
  if (input.claimedActorRole) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "命令行角色不得作为知识导入授权。",
    };
  }
  const tenantId = input.env.KNOWLEDGE_WP22_TENANT_ID?.trim() ?? "";
  const clinicId = input.env.KNOWLEDGE_WP22_CLINIC_ID?.trim() ?? "";
  const actorId = input.env.KNOWLEDGE_WP22_ACTOR_ID?.trim() ?? "";
  if (!tenantId || !clinicId || !actorId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "WP-2.2 入库必须使用环境中的可信执行身份与允许诊所范围。",
    };
  }
  if (
    !(tcmKnowledgeWp22Allowlist.tenantIds as readonly string[]).includes(
      tenantId,
    ) ||
    !(tcmKnowledgeWp22Allowlist.clinicIds as readonly string[]).includes(
      clinicId,
    ) ||
    !(tcmKnowledgeWp22Allowlist.actorIds as readonly string[]).includes(actorId)
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "WP-2.2 只接受已登记的合成夹具导入租户/诊所/操作者。",
    };
  }
  if (input.claimedTenantId && input.claimedTenantId !== tenantId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "声明的租户与可信允许范围不一致。",
    };
  }
  if (input.claimedClinicId && input.claimedClinicId !== clinicId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "声明的诊所与可信允许范围不一致。",
    };
  }
  if (input.claimedActorId && input.claimedActorId !== actorId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "声明的操作者与可信允许范围不一致。",
    };
  }
  return {
    ok: true,
    tenantId,
    clinicId,
    actorId,
    actorRole: westernKnowledgeFixtureImporterRole,
  };
}

function stringList(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return null;
  }
  return value as string[];
}

function sourceIdentityMatches(
  items: Array<Record<string, unknown>> | undefined,
  kind: string,
  codeField: string,
): boolean {
  return (items ?? []).every((item) => {
    const code = asTrimmedString(item[codeField]);
    return (
      code.length > 0 &&
      asTrimmedString(item.sourceIdentityId) ===
        stableTcmSourceIdentityId(kind, code)
    );
  });
}

export async function importTcmKnowledgeFixtures(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  importedAt: string;
  payload: MergedTcmKnowledgePayload;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<StageTcmKnowledgeResult> {
  if (
    input.payload.sourceKind !== "SYNTHETIC_TEST_ONLY" ||
    input.payload.licenseKind !== "SYNTHETIC_TEST_ONLY" ||
    input.payload.datasetId !== tcmKnowledgeSyntheticDatasetId ||
    input.payload.generatedBy !== tcmKnowledgeGeneratedBy ||
    input.payload.persistStatus !== "NOT_PERSISTED" ||
    input.payload.isPatientRecord
  ) {
    const audit = {
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED" as const,
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: input.payload.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED" as const,
      recordedAt: input.importedAt,
    };
    await input.repository.persistAudit(audit);
    return {
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "持久化入口只接受 WP-2.2 合成夹具产物。",
      audit,
    };
  }

  const rowIds = {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    releaseId: input.releaseId,
  };
  const herbs: KnowledgeHerbRecord[] = (input.payload.herbs ?? []).map(
    (item) => ({
      id: tcmKnowledgeRowId({
        ...rowIds,
        kind: "herb",
        code: asTrimmedString(item.herbCode),
      }),
      releaseId: input.releaseId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      drugType: "TCM_HERB",
      genericName: asTrimmedString(item.genericName),
      pinyin: asTrimmedString(item.pinyin) || null,
      aliases: null,
      nedlCode: asTrimmedString(item.herbCode),
      tcmCategory: asTrimmedString(item.tcmCategory) || null,
      tcmNature: asTrimmedString(item.tcmNature) || null,
      tcmFlavor: stringList(item.tcmFlavor),
      tcmMeridians: stringList(item.tcmMeridians),
      tcmToxicity: asTrimmedString(item.tcmToxicity) || null,
      dataSource: "TCM_DB_SYNTHETIC",
      reviewStatus: "DRAFT",
      isPatientRecord: false,
    }),
  );
  for (const herb of herbs) {
    if (
      asTrimmedString(
        (input.payload.herbs ?? []).find(
          (item) => asTrimmedString(item.herbCode) === herb.nedlCode,
        )?.sourceIdentityId,
      ) !== stableTcmSourceIdentityId("herb", herb.nedlCode) ||
      !findTcmHerbCatalogRow(herb)
    ) {
      const audit = {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED" as const,
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: input.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED" as const,
        recordedAt: input.importedAt,
      };
      await input.repository.persistAudit(audit);
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message: `饮片 ${herb.nedlCode} 不是已登记夹具行。`,
        audit,
      };
    }
  }

  const formulas: KnowledgeTcmFormulaRecord[] = (
    input.payload.formulas ?? []
  ).map((item) => ({
    id: tcmKnowledgeRowId({
      ...rowIds,
      kind: "formula",
      code: asTrimmedString(item.formulaCode),
    }),
    releaseId: input.releaseId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    formulaCode: asTrimmedString(item.formulaCode),
    formulaName: asTrimmedString(item.formulaName),
    formulaPinyin: asTrimmedString(item.formulaPinyin) || null,
    aliases: [asTrimmedString(item.formulaCode)],
    sourceType: "CLASSIC",
    sourceBook: asTrimmedString(item.sourceBook) || null,
    sourceChapter: null,
    composition: Array.isArray(item.composition)
      ? (item.composition as Array<{ herbCode?: unknown; role?: unknown }>).map(
          (part) => ({
            herbCode: asTrimmedString(part.herbCode),
            role: asTrimmedString(part.role),
          }),
        )
      : [],
    functions: null,
    indications: null,
    tcmPattern: null,
    copyrightStatus: "SYNTHETIC_TEST_ONLY",
    reviewStatus: "DRAFT",
  }));
  const classicTexts: KnowledgeClassicTextRecord[] = (
    input.payload.classicTexts ?? []
  ).map((item) => ({
    id: tcmKnowledgeRowId({
      ...rowIds,
      kind: "classic",
      code: asTrimmedString(item.textCode),
    }),
    releaseId: input.releaseId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    textCode: asTrimmedString(item.textCode),
    bookTitle: asTrimmedString(item.bookTitle),
    bookAuthor: asTrimmedString(item.bookAuthor) || null,
    bookDynasty: asTrimmedString(item.bookDynasty) || null,
    chapterTitle: asTrimmedString(item.chapterTitle),
    chapterNumber:
      typeof item.chapterNumber === "number" ? item.chapterNumber : null,
    contentLayer: "CLASSIC_ORIGINAL",
    originalText: asTrimmedString(item.originalText),
    relatedDiseases: null,
    relatedPatterns: null,
    relatedFormulas: null,
    relatedHerbs: null,
    copyrightStatus: "SYNTHETIC_TEST_ONLY",
    reviewStatus: "DRAFT",
  }));
  const diagnosisCodes: KnowledgeTcmDiagnosisCodeRecord[] = (
    input.payload.diagnosisCodes ?? []
  ).map((item) => ({
    id: tcmKnowledgeRowId({
      ...rowIds,
      kind: "dx",
      code: asTrimmedString(item.code),
    }),
    releaseId: input.releaseId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    codeSystem: asTrimmedString(item.codeSystem),
    code: asTrimmedString(item.code),
    display: asTrimmedString(item.display),
    codeType: "DISEASE",
    parentCode: null,
    categoryLevel:
      typeof item.categoryLevel === "number" ? item.categoryLevel : 0,
    icd10Mappings: null,
    reviewStatus: "DRAFT",
  }));
  const acupoints: KnowledgeAcupointRecord[] = (
    input.payload.acupoints ?? []
  ).map((item) => ({
    id: tcmKnowledgeRowId({
      ...rowIds,
      kind: "acupoint",
      code: asTrimmedString(item.code),
    }),
    releaseId: input.releaseId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    code: asTrimmedString(item.code),
    chineseName: asTrimmedString(item.chineseName),
    pinyin: asTrimmedString(item.pinyin) || null,
    meridianCode: asTrimmedString(item.meridianCode),
    meridianName: asTrimmedString(item.meridianName) || null,
    location: null,
    indications: null,
    contraindications: null,
    reviewStatus: "DRAFT",
  }));
  if (
    !sourceIdentityMatches(input.payload.formulas, "formula", "formulaCode") ||
    !sourceIdentityMatches(input.payload.classicTexts, "classic", "textCode") ||
    !sourceIdentityMatches(input.payload.diagnosisCodes, "dx", "code") ||
    !sourceIdentityMatches(input.payload.acupoints, "acupoint", "code")
  ) {
    const audit = {
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED" as const,
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: input.payload.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED" as const,
      recordedAt: input.importedAt,
    };
    await input.repository.persistAudit(audit);
    return {
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "中医夹具行必须携带已登记的显式编码身份。",
      audit,
    };
  }

  const existingContent = await input.repository.listReleaseContent({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const staged = stageTcmKnowledgeRelease({
    releaseId: input.releaseId,
    auditId: input.auditId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    datasetId: input.payload.datasetId,
    sourceKind: input.payload.sourceKind,
    title: "合成中医知识夹具",
    publisher: "AI Clinic OS synthetic TCM fixture",
    versionLabel: "wp22-v1",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    actorId: input.actorId,
    actorRole: input.actorRole,
    correlationId: input.correlationId,
    importedAt: input.importedAt,
    ...(input.payload.reviewStatus
      ? { requestedReviewStatus: input.payload.reviewStatus }
      : {}),
    ...(input.payload.releaseStatus
      ? { requestedReleaseStatus: input.payload.releaseStatus }
      : {}),
    herbs,
    formulas,
    classicTexts,
    diagnosisCodes,
    acupoints,
    existingContent,
  });
  if (!staged.ok) {
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  if (
    formulas.some(
      (formula) =>
        !tcmKnowledgeWp22FormulaCatalog.some(
          (row) => row.formulaCode === formula.formulaCode,
        ),
    ) ||
    classicTexts.some(
      (text) =>
        text.originalText !== tcmKnowledgeSyntheticClassicText ||
        !tcmKnowledgeWp22ClassicCatalog.some(
          (row) => row.textCode === text.textCode,
        ),
    ) ||
    diagnosisCodes.some(
      (row) =>
        !tcmKnowledgeWp22DiagnosisCatalog.some(
          (catalog) => catalog.code === row.code,
        ),
    ) ||
    acupoints.some(
      (row) =>
        !tcmKnowledgeWp22AcupointCatalog.some(
          (catalog) => catalog.code === row.code,
        ),
    )
  ) {
    const audit = {
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED" as const,
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: input.payload.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED" as const,
      recordedAt: input.importedAt,
    };
    await input.repository.persistAudit(audit);
    return {
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "中医夹具行必须精确匹配已登记目录。",
      audit,
    };
  }
  try {
    await input.repository.saveStagedRelease({
      release: staged.release,
      herbs: staged.herbs,
      formulas: staged.formulas,
      classicTexts: staged.classicTexts,
      diagnosisCodes: staged.diagnosisCodes,
      acupoints: staged.acupoints,
      audit: staged.audit,
    });
  } catch (error) {
    const failureCode = "KNOWLEDGE_ROW_INVALID" as const;
    await input.repository.persistAudit({
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: input.payload.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode,
      recordedAt: input.importedAt,
    });
    throw error;
  }
  return staged;
}

export async function importTcmKnowledgeMergedFile(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  importedAt: string;
  payloadPath: string;
  readFile: (path: string) => Promise<string>;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<StageTcmKnowledgeResult> {
  if (
    !isKnowledgeCatalogUuid(input.releaseId) ||
    !isKnowledgeCatalogUuid(input.auditId)
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "releaseId 与 auditId 必须是 UUID。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: tcmKnowledgeSyntheticDatasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID" as const,
        recordedAt: input.importedAt,
      },
    };
  }
  const payload = JSON.parse(
    await input.readFile(input.payloadPath),
  ) as MergedTcmKnowledgePayload;
  return importTcmKnowledgeFixtures({
    ...input,
    payload,
  });
}
