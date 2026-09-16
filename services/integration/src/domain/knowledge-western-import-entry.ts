import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import {
  KnowledgeContentHashConflictError,
  KnowledgeImportPersistError,
  stageWesternKnowledgeRelease,
  westernKnowledgeDrugTypes,
  type KnowledgeWesternIngestionFailureCode,
  type StageWesternKnowledgeResult,
  type WesternKnowledgeDrugInput,
  type WesternKnowledgeLicenseKind,
} from "./knowledge-western-ingestion.js";

export interface MergedWesternKnowledgePayload {
  datasetId: string;
  sourceKind: string;
  licenseKind: WesternKnowledgeLicenseKind;
  reviewStatus?: string;
  releaseStatus?: string;
  items: Array<Record<string, unknown>>;
}

export interface WesternKnowledgeImportRequest {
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
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function drugsFromMergedPayload(
  payload: MergedWesternKnowledgePayload,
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
  if (payload.releaseStatus && payload.releaseStatus !== "STAGED") {
    return {
      ok: false,
      code: "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      message: "合并结果不得预激活。",
    };
  }
  const drugs: WesternKnowledgeDrugInput[] = [];
  const seenNames = new Map<string, string>();
  for (const item of payload.items) {
    const genericName = asTrimmedString(item.genericName);
    const drugType = asTrimmedString(item.drugType);
    const id = asTrimmedString(item.id);
    if (!genericName || !id) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须有稳定 id 与 genericName。",
      };
    }
    if (drugType === "TCM_HERB") {
      return {
        ok: false,
        code: "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
        message: "中药饮片导入属于工作包 2.2，本切片不得写入。",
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
    if (!dataSource) {
      return {
        ok: false,
        code: "KNOWLEDGE_ROW_INVALID",
        message: "导入行必须有 dataSource。",
      };
    }
    const previous = seenNames.get(genericName);
    const identityKey = [
      asTrimmedString(item.approvalNumber),
      asTrimmedString(item.nedlCode),
    ].join("|");
    if (previous) {
      return {
        ok: false,
        code: "KNOWLEDGE_AMBIGUOUS_IDENTITY",
        message: `通用名 ${genericName} 对应多个身份，拒绝静默覆盖。`,
      };
    }
    seenNames.set(genericName, identityKey);
    if (asTrimmedString(item.indications) || asTrimmedString(item.labelProse)) {
      return {
        ok: false,
        code: "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
        message: "本切片只导入身份字段，不得写入说明书或版权正文。",
      };
    }
    drugs.push({
      id,
      drugType,
      genericName,
      pinyin: asTrimmedString(item.pinyin) || null,
      approvalNumber: asTrimmedString(item.approvalNumber) || null,
      nedlCode: asTrimmedString(item.nedlCode) || null,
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
  const parsed = drugsFromMergedPayload(request.payload);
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
  try {
    await request.repository.saveStagedRelease(staged);
    return staged;
  } catch (error) {
    const code: KnowledgeWesternIngestionFailureCode =
      error instanceof KnowledgeContentHashConflictError
        ? "KNOWLEDGE_CONTENT_HASH_CONFLICT"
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
      rowCount: parsed.drugs.length,
      failureCode: code,
      recordedAt: request.importedAt,
    };
    try {
      await request.repository.persistAudit(audit);
    } catch (auditError) {
      throw new KnowledgeImportPersistError(
        `导入失败审计无法写入: ${String(auditError)}`,
      );
    }
    if (error instanceof KnowledgeContentHashConflictError) {
      return {
        ok: false,
        code: "KNOWLEDGE_CONTENT_HASH_CONFLICT",
        message: error.message,
        audit,
      };
    }
    throw error;
  }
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
  const payload: MergedWesternKnowledgePayload = {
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
  };
  return importWesternKnowledgeFixtures({
    ...request,
    payload,
  });
}
