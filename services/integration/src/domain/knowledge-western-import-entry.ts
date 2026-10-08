import { hashCanonicalJson } from "./canonical-json-hash.js";
import type { KnowledgeReleaseProvenance } from "./knowledge-provenance.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  findWesternKnowledgeWp21CatalogRow,
  isKnowledgeCatalogUuid,
  isKnowledgeWriteOutcomeUnknownError,
  officialWesternIdentityDataSources,
  stableWesternKnowledgeDrugId,
  stageWesternKnowledgeRelease,
  westernKnowledgeDrugRowId,
  westernKnowledgeDrugTypes,
  westernKnowledgeFixtureImporterRole,
  westernKnowledgeGeneratedBy,
  westernKnowledgeImportUnknownMessage,
  westernKnowledgeNedlAnchoredDataSources,
  westernKnowledgeOfficialDatasetId,
  westernKnowledgeOfficialGeneratedBy,
  westernKnowledgeOfficialProvenanceStatuses,
  westernKnowledgeOfficialUnverifiedSourceUrl,
  westernKnowledgeOfficialUnverifiedVersionLabel,
  westernKnowledgeSyntheticDatasetId,
  westernKnowledgeWp21Allowlist,
  westernKnowledgeWp21OfficialAllowlist,
  westernKnowledgeWp21OfficialProductLinks,
  westernKnowledgeLicensedGeneratedBy,
  evaluateWesternLicensedImportGate,
  type KnowledgeWesternIngestionFailureCode,
  type StageWesternKnowledgeResult,
  type WesternKnowledgeDrugInput,
  type WesternKnowledgeLicenseKind,
  type WesternLicensedAllowlist,
} from "./knowledge-western-ingestion.js";

export interface MergedWesternKnowledgePayload {
  datasetId: string;
  sourceKind: string;
  licenseKind: WesternKnowledgeLicenseKind;
  reviewStatus?: string;
  releaseStatus?: string;
  persistStatus?: string;
  generatedBy?: string;
  isPatientRecord?: boolean;
  sourceUrl?: string;
  versionLabel?: string;
  sourceRevision?: string;
  extractSha256?: string;
  provenanceStatus?: string;
  allowedUse?: string;
  items: Array<Record<string, unknown>>;
}

export interface WesternKnowledgeImportRequest {
  /** Trusted source receipt supplied by the import adapter, never inferred from payload labels. */
  officialSourceReceipt?: KnowledgeReleaseProvenance;
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  importedAt: string;
  title?: string;
  publisher?: string;
  versionLabel?: string;
  payload: MergedWesternKnowledgePayload;
  repository: KnowledgeReferenceCatalogRepository;
  licensedAllowlist?: WesternLicensedAllowlist;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveWesternKnowledgeImportAuthority(input: {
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
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (input.claimedActorRole) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "命令行角色不得作为知识导入授权。",
    };
  }
  const tenantId = input.env.KNOWLEDGE_WP21_TENANT_ID?.trim() ?? "";
  const clinicId = input.env.KNOWLEDGE_WP21_CLINIC_ID?.trim() ?? "";
  const actorId = input.env.KNOWLEDGE_WP21_ACTOR_ID?.trim() ?? "";
  if (!tenantId || !clinicId || !actorId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "WP-2.1 入库必须使用环境中的可信执行身份与允许诊所范围。",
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
      message: "声明的操作者与夹具导入允许身份不一致。",
    };
  }
  return authorizeWesternKnowledgeImportScope({
    tenantId,
    clinicId,
    actorId,
  });
}

export function authorizeWesternKnowledgeImportScope(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
}):
  | {
      ok: true;
      tenantId: string;
      clinicId: string;
      actorId: string;
      actorRole: typeof westernKnowledgeFixtureImporterRole;
    }
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (
    !(westernKnowledgeWp21Allowlist.tenantIds as readonly string[]).includes(
      input.tenantId,
    ) ||
    !(westernKnowledgeWp21Allowlist.clinicIds as readonly string[]).includes(
      input.clinicId,
    ) ||
    !(westernKnowledgeWp21Allowlist.actorIds as readonly string[]).includes(
      input.actorId,
    )
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message:
        "WP-2.1 只接受已登记的合成夹具导入租户/诊所/操作者，进程环境不得自填任意身份。",
    };
  }
  return {
    ok: true,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: westernKnowledgeFixtureImporterRole,
  };
}

function syntheticPayloadFailure(
  payload: MergedWesternKnowledgePayload,
): { code: KnowledgeWesternIngestionFailureCode; message: string } | null {
  if (
    payload.sourceKind !== "SYNTHETIC_TEST_ONLY" ||
    payload.licenseKind !== "SYNTHETIC_TEST_ONLY"
  ) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "持久化入口只接受 SYNTHETIC_TEST_ONLY 合成夹具。",
    };
  }
  if (payload.datasetId !== westernKnowledgeSyntheticDatasetId) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "持久化入口只接受 nedl-2026-synthetic 数据集。",
    };
  }
  if (payload.persistStatus !== "NOT_PERSISTED") {
    return {
      code: "KNOWLEDGE_ROW_INVALID",
      message: "拒绝已持久化或缺少 persistStatus 的陈旧 payload。",
    };
  }
  if (payload.isPatientRecord) {
    return {
      code: "KNOWLEDGE_ROW_INVALID",
      message: "知识参考导入不得声明为患者病历。",
    };
  }
  if (payload.generatedBy !== westernKnowledgeGeneratedBy) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "持久化入口只接受受控 Python 合并器生成的夹具产物。",
    };
  }
  return null;
}

export function drugsFromMergedPayload(
  payload: MergedWesternKnowledgePayload,
  scope: { tenantId: string; clinicId: string; releaseId: string },
):
  | { ok: true; drugs: WesternKnowledgeDrugInput[] }
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (payload.reviewStatus && payload.reviewStatus !== "DRAFT") {
    return {
      ok: false,
      code: "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      message: "合并结果必须保持 DRAFT。",
    };
  }
  const syntheticFailure = syntheticPayloadFailure(payload);
  if (syntheticFailure) {
    return { ok: false, ...syntheticFailure };
  }
  if (payload.releaseStatus && payload.releaseStatus !== "STAGED") {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      message: "合并结果不得预激活。",
    };
  }
  const drugs: WesternKnowledgeDrugInput[] = [];
  const seenNames = new Map<string, string>();
  const seenNedlCodes = new Map<string, string>();
  for (const item of payload.items) {
    const genericName = asTrimmedString(item.genericName);
    const drugType = asTrimmedString(item.drugType);
    const nedlCode = asTrimmedString(item.nedlCode);
    if (!genericName) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须有 genericName。",
      };
    }
    if (drugType === "TCM_HERB") {
      return {
        ok: false,
        code: "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
        message: "中药饮片导入属于工作包 2.2，本切片不得写入。",
      };
    }
    if (!nedlCode) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须有 NEDL 来源编码，拒绝无来源身份的合成标签行。",
      };
    }
    const sourceIdentityId = stableWesternKnowledgeDrugId(nedlCode);
    const claimedIdentity = asTrimmedString(item.sourceIdentityId);
    if (!claimedIdentity) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须携带受控来源身份 sourceIdentityId。",
      };
    }
    if (claimedIdentity !== sourceIdentityId) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message:
          "调用者填写的药品 ID 必须等于 NEDL 来源身份，持久化行 ID 由批次作用域生成。",
      };
    }
    if (
      !westernKnowledgeDrugTypes.includes(
        drugType as (typeof westernKnowledgeDrugTypes)[number],
      )
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "本切片只接受 WESTERN 或 TCM_PATENT 身份行。",
      };
    }
    const dataSource = asTrimmedString(item.dataSource);
    if (
      !westernKnowledgeNedlAnchoredDataSources.includes(
        dataSource as (typeof westernKnowledgeNedlAnchoredDataSources)[number],
      )
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message:
          "持久化行必须锚定 NEDL 合成来源，拒绝 NMPA-only 或自填非 NEDL 数据源。",
      };
    }
    const previousName = seenNames.get(genericName);
    const previousCode = seenNedlCodes.get(nedlCode);
    if (previousName || previousCode) {
      return {
        ok: false,
        code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        message: `通用名或 NEDL 编码重复，拒绝静默覆盖：${genericName}/${nedlCode}。`,
      };
    }
    seenNames.set(genericName, nedlCode);
    seenNedlCodes.set(nedlCode, genericName);
    if (asTrimmedString(item.indications) || asTrimmedString(item.labelProse)) {
      return {
        ok: false,
        code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        message: "本切片只导入身份字段，不得写入说明书或版权正文。",
      };
    }
    const catalogRow = findWesternKnowledgeWp21CatalogRow({
      nedlCode,
      genericName,
      drugType,
      sourceIdentityId,
      dataSource,
      approvalNumber: asTrimmedString(item.approvalNumber) || null,
      dosageForm: asTrimmedString(item.dosageForm) || null,
      strength: asTrimmedString(item.strength) || null,
      manufacturer: asTrimmedString(item.manufacturer) || null,
      pinyin: asTrimmedString(item.pinyin) || null,
    });
    if (!catalogRow) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message:
          "持久化入口只接受已登记合成夹具中的产品行，拒绝自填 generatedBy 的未登记药品。",
      };
    }
    drugs.push({
      id: westernKnowledgeDrugRowId({
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        releaseId: scope.releaseId,
        nedlCode,
      }),
      drugType,
      genericName,
      pinyin: asTrimmedString(item.pinyin) || null,
      approvalNumber: asTrimmedString(item.approvalNumber) || null,
      nedlCode,
      dosageForm: asTrimmedString(item.dosageForm) || null,
      strength: asTrimmedString(item.strength) || null,
      manufacturer: asTrimmedString(item.manufacturer) || null,
      dataSource,
    });
  }
  return { ok: true, drugs };
}

export async function importWesternKnowledgeFixtures(
  request: WesternKnowledgeImportRequest,
): Promise<StageWesternKnowledgeResult> {
  const scope = authorizeWesternKnowledgeImportScope({
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    actorId: request.actorId,
  });
  if (!scope.ok) {
    return {
      ok: false,
      code: scope.code,
      message: scope.message,
      audit: {
        id: isKnowledgeCatalogUuid(request.auditId)
          ? request.auditId
          : "00000000-0000-4000-8000-000000000000",
        tenantId: "",
        clinicId: "",
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: "",
        actorRole: westernKnowledgeFixtureImporterRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: scope.code,
        recordedAt: request.importedAt,
      },
    };
  }
  if (request.actorRole !== westernKnowledgeFixtureImporterRole) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "WP-2.1 入库只记录可信夹具导入身份，不接受自填角色。",
      audit: {
        id: request.auditId,
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  if (
    !isKnowledgeCatalogUuid(request.releaseId) ||
    !isKnowledgeCatalogUuid(request.auditId)
  ) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "releaseId 与 auditId 必须是 0048 合同 UUID。",
      audit: {
        id: isKnowledgeCatalogUuid(request.auditId)
          ? request.auditId
          : "00000000-0000-4000-8000-000000000000",
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  const parsed = drugsFromMergedPayload(request.payload, {
    tenantId: scope.tenantId,
    clinicId: scope.clinicId,
    releaseId: request.releaseId,
  });
  const baseCommand = {
    releaseId: request.releaseId,
    auditId: request.auditId,
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    datasetId: request.payload.datasetId,
    sourceKind: request.payload.sourceKind,
    title: request.title ?? "合成基本药物目录夹具",
    publisher: request.publisher ?? "AI Clinic OS synthetic NEDL fixture",
    versionLabel: request.versionLabel ?? "wp21-v1",
    licenseKind: request.payload.licenseKind,
    actorId: request.actorId,
    actorRole: request.actorRole,
    correlationId: request.correlationId,
    importedAt: request.importedAt,
    ...(request.payload.reviewStatus
      ? { requestedReviewStatus: request.payload.reviewStatus }
      : {}),
    ...(request.payload.releaseStatus
      ? { requestedReleaseStatus: request.payload.releaseStatus }
      : {}),
    drugs: parsed.ok ? parsed.drugs : [],
    existingContent: [] as Array<{
      tenantId: string;
      clinicId: string;
      contentSha256: string;
    }>,
  };

  if (!parsed.ok) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: parsed.code,
      message: parsed.message,
      audit: {
        id: request.auditId,
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: parsed.code,
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }

  const existing = await request.repository.listReleaseContent({
    tenantId: request.tenantId,
    clinicId: request.clinicId,
  });
  const staged = stageWesternKnowledgeRelease({
    ...baseCommand,
    drugs: parsed.drugs,
    existingContent: existing,
  });
  if (!staged.ok) {
    if (staged.audit.tenantId && staged.audit.clinicId) {
      await request.repository.persistAudit(staged.audit);
    }
    return staged;
  }
  return commitStagedWesternKnowledgeRelease(request, staged);
}

export function parseWesternKnowledgePayload(
  raw: Record<string, unknown>,
): MergedWesternKnowledgePayload {
  return {
    datasetId: asTrimmedString(raw.datasetId),
    sourceKind: asTrimmedString(raw.sourceKind),
    licenseKind: asTrimmedString(
      raw.licenseKind,
    ) as WesternKnowledgeLicenseKind,
    items: Array.isArray(raw.items)
      ? (raw.items as Array<Record<string, unknown>>)
      : [],
    ...(typeof raw.reviewStatus === "string"
      ? { reviewStatus: raw.reviewStatus }
      : {}),
    ...(typeof raw.releaseStatus === "string"
      ? { releaseStatus: raw.releaseStatus }
      : {}),
    ...(typeof raw.persistStatus === "string"
      ? { persistStatus: raw.persistStatus }
      : {}),
    ...(typeof raw.isPatientRecord === "boolean"
      ? { isPatientRecord: raw.isPatientRecord }
      : {}),
    ...(typeof raw.generatedBy === "string"
      ? { generatedBy: raw.generatedBy }
      : {}),
    ...(typeof raw.sourceUrl === "string" ? { sourceUrl: raw.sourceUrl } : {}),
    ...(typeof raw.versionLabel === "string"
      ? { versionLabel: raw.versionLabel }
      : {}),
    ...(typeof raw.sourceRevision === "string"
      ? { sourceRevision: raw.sourceRevision }
      : {}),
    ...(typeof raw.extractSha256 === "string"
      ? { extractSha256: raw.extractSha256 }
      : {}),
    ...(typeof raw.allowedUse === "string"
      ? { allowedUse: raw.allowedUse }
      : {}),
    ...(typeof raw.provenanceStatus === "string"
      ? { provenanceStatus: raw.provenanceStatus }
      : {}),
  };
}

export function isOfficialWesternIdentityPayload(
  payload: MergedWesternKnowledgePayload,
): boolean {
  return payload.generatedBy === westernKnowledgeOfficialGeneratedBy;
}

export function isLicensedWesternPayload(
  payload: MergedWesternKnowledgePayload,
): boolean {
  return payload.generatedBy === westernKnowledgeLicensedGeneratedBy;
}

export function resolveWesternOfficialIdentityImportAuthority(input: {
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
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (input.claimedActorRole) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "命令行角色不得作为知识导入授权。",
    };
  }
  const tenantId = input.env.KNOWLEDGE_WP21_OFFICIAL_TENANT_ID?.trim() ?? "";
  const clinicId = input.env.KNOWLEDGE_WP21_OFFICIAL_CLINIC_ID?.trim() ?? "";
  const actorId = input.env.KNOWLEDGE_WP21_OFFICIAL_ACTOR_ID?.trim() ?? "";
  if (!tenantId || !clinicId || !actorId) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "官方身份入库必须使用环境中的可信执行身份与允许诊所范围。",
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
      message: "声明的操作者与官方身份导入允许身份不一致。",
    };
  }
  return authorizeWesternOfficialIdentityImportScope({
    tenantId,
    clinicId,
    actorId,
  });
}

export function authorizeWesternOfficialIdentityImportScope(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
}):
  | {
      ok: true;
      tenantId: string;
      clinicId: string;
      actorId: string;
      actorRole: typeof westernKnowledgeFixtureImporterRole;
    }
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (
    !(
      westernKnowledgeWp21OfficialAllowlist.tenantIds as readonly string[]
    ).includes(input.tenantId) ||
    !(
      westernKnowledgeWp21OfficialAllowlist.clinicIds as readonly string[]
    ).includes(input.clinicId) ||
    !(
      westernKnowledgeWp21OfficialAllowlist.actorIds as readonly string[]
    ).includes(input.actorId)
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message:
        "官方身份导入只接受已登记的租户/诊所/操作者，进程环境不得自填任意身份。",
    };
  }
  return {
    ok: true,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: westernKnowledgeFixtureImporterRole,
  };
}

function officialPayloadFailure(
  payload: MergedWesternKnowledgePayload,
): { code: KnowledgeWesternIngestionFailureCode; message: string } | null {
  if (
    payload.sourceKind !== "OFFICIAL" ||
    payload.licenseKind !== "OFFICIAL_PUBLIC_NOTICE"
  ) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "官方身份持久化入口只接受 OFFICIAL + OFFICIAL_PUBLIC_NOTICE。",
    };
  }
  if (payload.datasetId !== westernKnowledgeOfficialDatasetId) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "官方身份持久化入口只接受 nedl-2026-identity 数据集。",
    };
  }
  if (payload.persistStatus !== "NOT_PERSISTED") {
    return {
      code: "KNOWLEDGE_ROW_INVALID",
      message: "拒绝已持久化或缺少 persistStatus 的陈旧 payload。",
    };
  }
  if (payload.isPatientRecord) {
    return {
      code: "KNOWLEDGE_ROW_INVALID",
      message: "知识参考导入不得声明为患者病历。",
    };
  }
  if (payload.generatedBy !== westernKnowledgeOfficialGeneratedBy) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message: "官方身份入口只接受受控 parse_nedl_identity.py 产物。",
    };
  }
  const provenanceStatus = asTrimmedString(payload.provenanceStatus);
  if (
    provenanceStatus &&
    !(westernKnowledgeOfficialProvenanceStatuses as readonly string[]).includes(
      provenanceStatus,
    )
  ) {
    return {
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
      message:
        "官方身份摘录不得自称为已核验公告，只允许测试或操作者未核验标记。",
    };
  }
  return null;
}

export function drugsFromOfficialIdentityPayload(
  payload: MergedWesternKnowledgePayload,
  scope: { tenantId: string; clinicId: string; releaseId: string },
):
  | { ok: true; drugs: WesternKnowledgeDrugInput[] }
  | { ok: false; code: KnowledgeWesternIngestionFailureCode; message: string } {
  if (payload.reviewStatus && payload.reviewStatus !== "DRAFT") {
    return {
      ok: false,
      code: "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      message: "合并结果必须保持 DRAFT。",
    };
  }
  const officialFailure = officialPayloadFailure(payload);
  if (officialFailure) {
    return { ok: false, ...officialFailure };
  }
  if (payload.releaseStatus && payload.releaseStatus !== "STAGED") {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      message: "合并结果不得预激活。",
    };
  }
  const drugs: WesternKnowledgeDrugInput[] = [];
  const seenNames = new Map<string, string>();
  const seenNedlCodes = new Map<string, string>();
  const seenApprovals = new Map<string, string>();
  for (const item of payload.items) {
    const genericName = asTrimmedString(item.genericName);
    const drugType = asTrimmedString(item.drugType);
    const nedlCode = asTrimmedString(item.nedlCode);
    if (!genericName) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须有 genericName。",
      };
    }
    if (drugType === "TCM_HERB") {
      return {
        ok: false,
        code: "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
        message: "中药饮片导入属于工作包 2.2，本切片不得写入。",
      };
    }
    if (!nedlCode) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "官方身份行必须有 NEDL 来源编码，拒绝自由文本药名。",
      };
    }
    if (nedlCode.startsWith("SYN-")) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message:
          "官方身份编码不得使用 SYN- 前缀，合成夹具不得混进官方 payload。",
      };
    }
    const sourceIdentityId = stableWesternKnowledgeDrugId(nedlCode);
    const claimedIdentity = asTrimmedString(item.sourceIdentityId);
    if (!claimedIdentity) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须携带受控来源身份 sourceIdentityId。",
      };
    }
    if (claimedIdentity !== sourceIdentityId) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message:
          "调用者填写的药品 ID 必须等于 NEDL 来源身份，持久化行 ID 由批次作用域生成。",
      };
    }
    if (
      !westernKnowledgeDrugTypes.includes(
        drugType as (typeof westernKnowledgeDrugTypes)[number],
      )
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "本切片只接受 WESTERN 或 TCM_PATENT 身份行。",
      };
    }
    const dataSource = asTrimmedString(item.dataSource);
    if (
      !(officialWesternIdentityDataSources as readonly string[]).includes(
        dataSource,
      )
    ) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message:
          "官方身份行必须锚定 NEDL_2026 或 NEDL_NMPA_PUBLIC，拒绝合成夹具数据源。",
      };
    }
    const previousName = seenNames.get(genericName);
    const previousCode = seenNedlCodes.get(nedlCode);
    if (previousName || previousCode) {
      return {
        ok: false,
        code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        message: `通用名或 NEDL 编码重复，拒绝静默覆盖：${genericName}/${nedlCode}。`,
      };
    }
    seenNames.set(genericName, nedlCode);
    seenNedlCodes.set(nedlCode, genericName);
    const approvalNumber = asTrimmedString(item.approvalNumber);
    if (approvalNumber) {
      const previousApproval = seenApprovals.get(approvalNumber);
      if (previousApproval && previousApproval !== genericName) {
        return {
          ok: false,
          code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
          message: `批准文号 ${approvalNumber} 对应多个通用名，拒绝静默覆盖。`,
        };
      }
      seenApprovals.set(approvalNumber, genericName);
    }
    const manufacturer = asTrimmedString(item.manufacturer);
    const mappedLink = westernKnowledgeWp21OfficialProductLinks.find(
      (link) => link.nedlCode === nedlCode,
    );
    if (dataSource === "NEDL_NMPA_PUBLIC") {
      if (!mappedLink) {
        return {
          ok: false,
          code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
          message:
            "NEDL_NMPA_PUBLIC 必须命中已登记的显式 productLinks，generatedBy 不能证明批准文号。",
        };
      }
      if (!approvalNumber || approvalNumber !== mappedLink.nmpaApprovalNumber) {
        return {
          ok: false,
          code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
          message: `批准文号必须等于 productLinks 中 ${nedlCode} 的已登记映射。`,
        };
      }
    }
    if (dataSource === "NEDL_2026" && (approvalNumber || manufacturer)) {
      return {
        ok: false,
        code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
        message: "纯 NEDL 行不得携带未核验批准文号或厂家。",
      };
    }
    if (approvalNumber || manufacturer) {
      if (!mappedLink) {
        return {
          ok: false,
          code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
          message: "未登记在显式 productLinks 中的批准文号或厂家不得入库。",
        };
      }
      if (approvalNumber && approvalNumber !== mappedLink.nmpaApprovalNumber) {
        return {
          ok: false,
          code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
          message: `批准文号 ${approvalNumber} 与 productLinks 映射不一致。`,
        };
      }
    }
    if (asTrimmedString(item.indications) || asTrimmedString(item.labelProse)) {
      return {
        ok: false,
        code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        message: "本切片只导入身份字段，不得写入说明书或版权正文。",
      };
    }
    drugs.push({
      id: westernKnowledgeDrugRowId({
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        releaseId: scope.releaseId,
        nedlCode,
      }),
      drugType,
      genericName,
      pinyin: asTrimmedString(item.pinyin) || null,
      approvalNumber: approvalNumber || null,
      nedlCode,
      dosageForm: asTrimmedString(item.dosageForm) || null,
      strength: asTrimmedString(item.strength) || null,
      manufacturer: manufacturer || null,
      dataSource,
    });
  }
  return { ok: true, drugs };
}

function officialReleaseProvenance(payload: MergedWesternKnowledgePayload): {
  sourceUrl: string;
  sourceRevision: string;
  versionLabel: string;
} {
  const extractSha256 = asTrimmedString(payload.extractSha256);
  const sourceRevision =
    asTrimmedString(payload.sourceRevision) ||
    (extractSha256
      ? `extract-sha256:${extractSha256}`
      : "unverified:missing-extract-hash");
  return {
    sourceUrl:
      asTrimmedString(payload.sourceUrl) ||
      westernKnowledgeOfficialUnverifiedSourceUrl,
    sourceRevision,
    versionLabel:
      asTrimmedString(payload.versionLabel) ||
      westernKnowledgeOfficialUnverifiedVersionLabel,
  };
}

function unknownImportResult(
  request: WesternKnowledgeImportRequest,
  staged: Extract<StageWesternKnowledgeResult, { ok: true }>,
): StageWesternKnowledgeResult {
  return {
    ok: false,
    code: "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN",
    message: westernKnowledgeImportUnknownMessage,
    audit: staged.audit,
  };
}

async function confirmWesternImportWrite(
  request: WesternKnowledgeImportRequest,
  staged: Extract<StageWesternKnowledgeResult, { ok: true }>,
): Promise<"confirmed" | "absent" | "unknown"> {
  try {
    const release = await request.repository.getRelease({
      tenantId: request.tenantId,
      clinicId: request.clinicId,
      releaseId: request.releaseId,
    });
    const drugs = await request.repository.listDrugs({
      tenantId: request.tenantId,
      clinicId: request.clinicId,
      releaseId: request.releaseId,
    });
    const audits = await request.repository.listAudits({
      tenantId: request.tenantId,
      clinicId: request.clinicId,
    });
    const imported = audits.find((row) => row.id === request.auditId);
    if (
      release &&
      release.status === "STAGED" &&
      release.reviewStatus === "DRAFT" &&
      release.tenantId === request.tenantId &&
      release.clinicId === request.clinicId &&
      release.contentSha256 === staged.release.contentSha256 &&
      release.sourceKind === staged.release.sourceKind &&
      release.licenseKind === staged.release.licenseKind &&
      hashCanonicalJson(release.sourceProvenance ?? null) ===
        hashCanonicalJson(staged.release.sourceProvenance ?? null) &&
      drugs.length === staged.drugs.length &&
      staged.drugs.every((expected) =>
        drugs.some(
          (actual) =>
            actual.id === expected.id &&
            actual.releaseId === expected.releaseId &&
            actual.tenantId === expected.tenantId &&
            actual.clinicId === expected.clinicId &&
            actual.approvalNumber === expected.approvalNumber &&
            actual.nedlCode === expected.nedlCode &&
            actual.genericName === expected.genericName &&
            actual.dosageForm === expected.dosageForm &&
            actual.strength === expected.strength &&
            actual.manufacturer === expected.manufacturer &&
            actual.reviewStatus === "DRAFT",
        ),
      ) &&
      imported &&
      imported.releaseId === request.releaseId &&
      imported.actorId === request.actorId &&
      imported.contentSha256 === staged.release.contentSha256 &&
      imported.eventType === "KNOWLEDGE_RELEASE_IMPORTED" &&
      imported.failureCode === null
    ) {
      return "confirmed";
    }
    return !release && drugs.length === 0 && !imported ? "absent" : "unknown";
  } catch {
    return "unknown";
  }
}

async function recordDeterminedImportFailure(
  request: WesternKnowledgeImportRequest,
  staged: Extract<StageWesternKnowledgeResult, { ok: true }>,
  error: unknown,
): Promise<StageWesternKnowledgeResult> {
  const code: KnowledgeWesternIngestionFailureCode =
    error instanceof KnowledgeContentHashConflictError
      ? "KNOWLEDGE_CONTENT_HASH_CONFLICT"
      : error instanceof KnowledgeIdentityConflictError
        ? "KNOWLEDGE_ID_CONFLICT"
        : "KNOWLEDGE_ROW_INVALID";
  const audit = {
    id: request.auditId,
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED" as const,
    releaseId: null,
    actorId: request.actorId,
    actorRole: request.actorRole,
    correlationId: request.correlationId,
    datasetId: request.payload.datasetId,
    contentSha256: staged.release.contentSha256,
    rowCount: staged.drugs.length,
    failureCode: code,
    recordedAt: request.importedAt,
  };
  try {
    await request.repository.persistAudit(audit);
  } catch {
    return unknownImportResult(request, staged);
  }
  if (
    error instanceof KnowledgeContentHashConflictError ||
    error instanceof KnowledgeIdentityConflictError
  ) {
    return {
      ok: false,
      code,
      message: error instanceof Error ? error.message : String(error),
      audit,
    };
  }
  throw error;
}

async function commitStagedWesternKnowledgeRelease(
  request: WesternKnowledgeImportRequest,
  staged: Extract<StageWesternKnowledgeResult, { ok: true }>,
): Promise<StageWesternKnowledgeResult> {
  try {
    await request.repository.saveStagedRelease(staged);
    return staged;
  } catch (error) {
    const confirmed = await confirmWesternImportWrite(request, staged);
    if (confirmed === "confirmed") {
      return staged;
    }
    if (isKnowledgeWriteOutcomeUnknownError(error) || confirmed === "unknown") {
      return unknownImportResult(request, staged);
    }
    return recordDeterminedImportFailure(request, staged, error);
  }
}

async function persistWesternKnowledgeImport(
  request: WesternKnowledgeImportRequest,
  parsed:
    | { ok: true; drugs: WesternKnowledgeDrugInput[] }
    | {
        ok: false;
        code: KnowledgeWesternIngestionFailureCode;
        message: string;
      },
  defaults: {
    title: string;
    publisher: string;
    versionLabel: string;
    sourceUrl?: string | null;
    sourceRevision?: string | null;
    sourceProvenance?: KnowledgeReleaseProvenance | null;
  },
): Promise<StageWesternKnowledgeResult> {
  const baseCommand = {
    releaseId: request.releaseId,
    auditId: request.auditId,
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    datasetId: request.payload.datasetId,
    sourceKind: request.payload.sourceKind,
    title: request.title ?? defaults.title,
    publisher: request.publisher ?? defaults.publisher,
    versionLabel:
      request.versionLabel ??
      (asTrimmedString(request.payload.versionLabel) || defaults.versionLabel),
    licenseKind: request.payload.licenseKind,
    sourceUrl: defaults.sourceUrl ?? null,
    sourceRevision: defaults.sourceRevision ?? null,
    actorId: request.actorId,
    actorRole: request.actorRole,
    correlationId: request.correlationId,
    importedAt: request.importedAt,
    ...(request.payload.reviewStatus
      ? { requestedReviewStatus: request.payload.reviewStatus }
      : {}),
    ...(request.payload.releaseStatus
      ? { requestedReleaseStatus: request.payload.releaseStatus }
      : {}),
    drugs: parsed.ok ? parsed.drugs : [],
    existingContent: [] as Array<{
      tenantId: string;
      clinicId: string;
      contentSha256: string;
    }>,
  };

  if (!parsed.ok) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: parsed.code,
      message: parsed.message,
      audit: {
        id: request.auditId,
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: parsed.code,
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }

  const existing = await request.repository.listReleaseContent({
    tenantId: request.tenantId,
    clinicId: request.clinicId,
  });
  const staged = stageWesternKnowledgeRelease({
    ...baseCommand,
    drugs: parsed.drugs,
    existingContent: existing,
  });
  if (!staged.ok) {
    if (staged.audit.tenantId && staged.audit.clinicId) {
      await request.repository.persistAudit(staged.audit);
    }
    return staged;
  }
  staged.release.sourceProvenance = defaults.sourceProvenance ?? null;
  return commitStagedWesternKnowledgeRelease(request, staged);
}

export async function importWesternOfficialIdentity(
  request: WesternKnowledgeImportRequest,
): Promise<StageWesternKnowledgeResult> {
  const scope = authorizeWesternOfficialIdentityImportScope({
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    actorId: request.actorId,
  });
  if (!scope.ok) {
    return {
      ok: false,
      code: scope.code,
      message: scope.message,
      audit: {
        id: isKnowledgeCatalogUuid(request.auditId)
          ? request.auditId
          : "00000000-0000-4000-8000-000000000000",
        tenantId: "",
        clinicId: "",
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: "",
        actorRole: westernKnowledgeFixtureImporterRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: scope.code,
        recordedAt: request.importedAt,
      },
    };
  }
  if (request.actorRole !== westernKnowledgeFixtureImporterRole) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      message: "官方身份入库只记录可信夹具导入身份，不接受自填角色。",
      audit: {
        id: request.auditId,
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  if (
    !isKnowledgeCatalogUuid(request.releaseId) ||
    !isKnowledgeCatalogUuid(request.auditId)
  ) {
    const result: StageWesternKnowledgeResult = {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "releaseId 与 auditId 必须是 0048 合同 UUID。",
      audit: {
        id: isKnowledgeCatalogUuid(request.auditId)
          ? request.auditId
          : "00000000-0000-4000-8000-000000000000",
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
        releaseId: null,
        actorId: request.actorId,
        actorRole: request.actorRole,
        correlationId: request.correlationId,
        datasetId: request.payload.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: request.importedAt,
      },
    };
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  const parsed = drugsFromOfficialIdentityPayload(request.payload, {
    tenantId: scope.tenantId,
    clinicId: scope.clinicId,
    releaseId: request.releaseId,
  });
  const provenance = officialReleaseProvenance(request.payload);
  return persistWesternKnowledgeImport(request, parsed, {
    title: "国家基本药物目录公开身份",
    publisher: "National Essential Drug List public notice",
    versionLabel: provenance.versionLabel,
    sourceUrl: provenance.sourceUrl,
    sourceRevision: provenance.sourceRevision,
    sourceProvenance:
      request.officialSourceReceipt &&
      request.officialSourceReceipt.purpose === "IDENTITY_ONLY" &&
      request.officialSourceReceipt.sourceFileSha256 ===
        request.payload.extractSha256 &&
      request.officialSourceReceipt.sourceUrl === provenance.sourceUrl &&
      request.officialSourceReceipt.versionLabel === provenance.versionLabel
        ? request.officialSourceReceipt
        : null,
  });
}

export async function importWesternLicensedKnowledge(
  request: WesternKnowledgeImportRequest,
): Promise<StageWesternKnowledgeResult> {
  const failedAudit = (
    code: KnowledgeWesternIngestionFailureCode,
    message: string,
  ): StageWesternKnowledgeResult => ({
    ok: false,
    code,
    message,
    audit: {
      id: isKnowledgeCatalogUuid(request.auditId)
        ? request.auditId
        : "00000000-0000-4000-8000-000000000000",
      tenantId: request.tenantId,
      clinicId: request.clinicId,
      eventType: "KNOWLEDGE_RELEASE_IMPORT_FAILED",
      releaseId: null,
      actorId: request.actorId,
      actorRole: request.actorRole,
      correlationId: request.correlationId,
      datasetId: request.payload.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: code,
      recordedAt: request.importedAt,
    },
  });
  if (!request.licensedAllowlist) {
    const result = failedAudit(
      "KNOWLEDGE_LICENSE_PACK_REQUIRED",
      "许可入口必须注入经校验的允许名单，不得使用领域层硬编码空表。",
    );
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  const gate = evaluateWesternLicensedImportGate({
    tenantId: request.tenantId,
    clinicId: request.clinicId,
    actorId: request.actorId,
    payload: request.payload,
    allowlist: request.licensedAllowlist,
  });
  if (!gate.ok) {
    const result = failedAudit(gate.code, gate.message);
    if (result.audit.tenantId && result.audit.clinicId) {
      await request.repository.persistAudit(result.audit);
    }
    return result;
  }
  if (request.actorRole !== westernKnowledgeFixtureImporterRole) {
    const result = failedAudit(
      "KNOWLEDGE_ACTOR_NOT_AUTHORIZED",
      "许可知识入库只记录可信导入身份，不接受自填角色。",
    );
    await request.repository.persistAudit(result.audit);
    return result;
  }
  if (
    !isKnowledgeCatalogUuid(request.releaseId) ||
    !isKnowledgeCatalogUuid(request.auditId)
  ) {
    const result = failedAudit(
      "KNOWLEDGE_ROW_INVALID",
      "releaseId 与 auditId 必须是 0048 合同 UUID。",
    );
    await request.repository.persistAudit(result.audit);
    return result;
  }
  const drugs = request.payload.items.map((item) => {
    const approvalNumber = asTrimmedString(item.approvalNumber);
    return {
      id: westernKnowledgeDrugRowId({
        tenantId: request.tenantId,
        clinicId: request.clinicId,
        releaseId: request.releaseId,
        nedlCode: approvalNumber,
      }),
      drugType: "WESTERN",
      genericName: asTrimmedString(item.genericName),
      approvalNumber,
      dosageForm: asTrimmedString(item.dosageForm) || null,
      strength: asTrimmedString(item.strength) || null,
      manufacturer: asTrimmedString(item.manufacturer) || null,
      dataSource: "LICENSED_STRUCTURED_FIELDS",
      nedlCode: asTrimmedString(item.nedlCode) || null,
    };
  });
  return persistWesternKnowledgeImport(
    request,
    { ok: true, drugs },
    {
      sourceProvenance: {
        purpose: "STRUCTURED_DRUG_INSTRUCTION",
        sourceFileSha256: request.licensedAllowlist.licensePack!.contentSha256,
        sourceUrl: request.licensedAllowlist.licensePack!.sourceUrl,
        versionLabel: request.licensedAllowlist.licensePack!.versionLabel,
        licenseReference: westernKnowledgeLicensedGeneratedBy,
        allowedUse: request.licensedAllowlist.licensePack!.allowedUse,
        productLinks: request.licensedAllowlist.productLinks.map((row) => ({
          ...row,
        })),
      },
      title: "诊所许可西药知识",
      publisher: "clinic-licensed",
      versionLabel: request.payload.versionLabel ?? "",
      sourceUrl: request.payload.sourceUrl ?? null,
      sourceRevision: request.payload.extractSha256
        ? `extract-sha256:${request.payload.extractSha256}`
        : null,
    },
  );
}

export async function importWesternKnowledgeMergedFile(
  request: Omit<WesternKnowledgeImportRequest, "payload"> & {
    payloadPath: string;
    readFile: (path: string) => Promise<string>;
  },
): Promise<StageWesternKnowledgeResult> {
  const raw = JSON.parse(await request.readFile(request.payloadPath)) as Record<
    string,
    unknown
  >;
  const payload = parseWesternKnowledgePayload(raw);
  if (isLicensedWesternPayload(payload)) {
    return importWesternLicensedKnowledge({
      ...request,
      payload,
    });
  }
  if (isOfficialWesternIdentityPayload(payload)) {
    return importWesternOfficialIdentity({
      ...request,
      payload,
    });
  }
  return importWesternKnowledgeFixtures({
    ...request,
    payload,
  });
}
