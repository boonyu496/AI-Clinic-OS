import {
  hasValidKnowledgeReleaseSource,
  type KnowledgeReleaseProvenance,
} from "./knowledge-provenance.js";
import { evaluateKnowledgeDatasetUniqueness } from "./knowledge-reference-scope.js";
import {
  isKnowledgeCatalogUuid,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeWesternIngestionFailureCode,
} from "./knowledge-western-ingestion.js";

export type KnowledgeReviewDecision = "APPROVE" | "REJECT";

export type KnowledgeReviewStatus = "DRAFT" | "APPROVED" | "REJECTED";

export type KnowledgeReleaseLifecycleStatus =
  "STAGED" | "ACTIVE" | "SUPERSEDED" | "REVOKED";

export function isClinicAuthoredFirstParty(release: {
  sourceKind: string;
  licenseKind: string;
}): boolean {
  return (
    release.sourceKind === "INTERNAL" &&
    release.licenseKind === "FIRST_PARTY_CLINIC_AUTHORED"
  );
}

export type KnowledgeReviewFailureCode =
  | KnowledgeWesternIngestionFailureCode
  | "KNOWLEDGE_ACTIVE_DATASET_CONFLICT"
  | "KNOWLEDGE_REVIEW_STATE_INVALID"
  | "KNOWLEDGE_SOURCE_PROVENANCE_INVALID";

export interface KnowledgeReviewReleaseRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  datasetId: string;
  sourceKind: string;
  title: string;
  publisher: string;
  versionLabel: string;
  licenseKind: string;
  contentSha256: string;
  sourceProvenance?: KnowledgeReleaseProvenance | null;
  sourceUrl?: string | null;
  sourceRevision?: string | null;
  rowCount: number;
  status: KnowledgeReleaseLifecycleStatus;
  reviewStatus: KnowledgeReviewStatus;
  importedBy: string;
  importedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  isPatientRecord: false;
}

export interface KnowledgeReviewIdentityRow {
  kind: "drug" | "herb" | "formula" | "classic" | "diagnosis" | "acupoint";
  code: string;
  displayName: string;
  reviewStatus?: KnowledgeReviewStatus;
  id?: string;
  releaseId?: string;
  officialCode?: string | null;
  sourceVersionLabel?: string;
}

export interface ReviewKnowledgeReleaseCommand {
  release: KnowledgeReviewReleaseRecord;
  identityRows: KnowledgeReviewIdentityRow[];
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  auditId: string;
  reviewedAt: string;
  decision: KnowledgeReviewDecision;
}

export interface PublishKnowledgeReleaseCommand {
  release: KnowledgeReviewReleaseRecord;
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  auditId: string;
  publishedAt: string;
  existingActive: Array<{
    tenantId: string;
    clinicId: string;
    datasetId: string;
    status: string;
  }>;
}

export interface RevokeKnowledgeReleaseCommand {
  release: KnowledgeReviewReleaseRecord;
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  auditId: string;
  revokedAt: string;
}

export type KnowledgeReviewResult =
  | {
      ok: true;
      release: KnowledgeReviewReleaseRecord;
      audit: KnowledgeIngestionAuditRecord;
    }
  | {
      ok: false;
      code: KnowledgeReviewFailureCode;
      message: string;
      audit: KnowledgeIngestionAuditRecord;
    };

function failed(
  input: {
    auditId: string;
    tenantId: string;
    clinicId: string;
    releaseId: string | null;
    actorId: string;
    actorRole: string;
    correlationId: string;
    datasetId: string;
    recordedAt: string;
    eventType:
      | "KNOWLEDGE_RELEASE_REVIEW_FAILED"
      | "KNOWLEDGE_RELEASE_ACTIVATE_FAILED"
      | "KNOWLEDGE_RELEASE_REVOKE_FAILED";
  },
  code: KnowledgeReviewFailureCode,
  message: string,
): Extract<KnowledgeReviewResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: {
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: input.eventType,
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: input.datasetId,
      contentSha256: null,
      rowCount: 0,
      failureCode: code,
      recordedAt: input.recordedAt,
    },
  };
}

export function reviewKnowledgeRelease(
  command: ReviewKnowledgeReleaseCommand,
): KnowledgeReviewResult {
  const failBase = {
    auditId: command.auditId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    releaseId: command.release.id,
    actorId: command.actorId,
    actorRole: command.actorRole,
    correlationId: command.correlationId,
    datasetId: command.release.datasetId,
    recordedAt: command.reviewedAt,
    eventType: "KNOWLEDGE_RELEASE_REVIEW_FAILED" as const,
  };
  if (
    !isKnowledgeCatalogUuid(command.release.id) ||
    !isKnowledgeCatalogUuid(command.auditId)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_ROW_INVALID",
      "releaseId 与 auditId 必须是 UUID。",
    );
  }
  if (
    command.tenantId !== command.release.tenantId ||
    command.clinicId !== command.release.clinicId
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_CROSS_SCOPE_REFERENCE",
      "不得审核其他租户或诊所的知识批次。",
    );
  }
  if (command.release.isPatientRecord) {
    return failed(
      failBase,
      "KNOWLEDGE_ROW_INVALID",
      "知识审核不得处理患者记录。",
    );
  }
  if (
    command.actorId === command.release.importedBy &&
    !isClinicAuthoredFirstParty(command.release)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      "知识导入者不得审核自己导入的批次。",
    );
  }
  if (command.release.status !== "STAGED") {
    return failed(
      failBase,
      "KNOWLEDGE_REVIEW_STATE_INVALID",
      "只有 STAGED 批次可以审核。",
    );
  }
  if (command.release.reviewStatus !== "DRAFT") {
    return failed(
      failBase,
      "KNOWLEDGE_REVIEW_STATE_INVALID",
      "只有 DRAFT 批次可以审核，不得跳过或重复审核。",
    );
  }
  if (command.identityRows.length === 0 || command.release.rowCount < 1) {
    return failed(failBase, "KNOWLEDGE_EMPTY_RELEASE", "空批次不得审核。");
  }

  if (
    command.decision === "APPROVE" &&
    !hasValidKnowledgeReleaseSource(
      command.release,
      new Date(command.reviewedAt),
    )
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
      "来源、许可用途、原件哈希或版本不完整/冲突，禁止审核升格。 ",
    );
  }

  const nextReview: KnowledgeReviewStatus =
    command.decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const release: KnowledgeReviewReleaseRecord = {
    ...command.release,
    reviewStatus: nextReview,
    reviewedBy: command.actorId,
    reviewedAt: command.reviewedAt,
    status: "STAGED",
  };
  return {
    ok: true,
    release,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType:
        command.decision === "APPROVE"
          ? "KNOWLEDGE_RELEASE_APPROVED"
          : "KNOWLEDGE_RELEASE_REJECTED",
      releaseId: command.release.id,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.release.datasetId,
      contentSha256: command.release.contentSha256,
      rowCount: command.release.rowCount,
      failureCode: null,
      recordedAt: command.reviewedAt,
    },
  };
}

export function publishKnowledgeRelease(
  command: PublishKnowledgeReleaseCommand,
): KnowledgeReviewResult {
  const failBase = {
    auditId: command.auditId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    releaseId: command.release.id,
    actorId: command.actorId,
    actorRole: command.actorRole,
    correlationId: command.correlationId,
    datasetId: command.release.datasetId,
    recordedAt: command.publishedAt,
    eventType: "KNOWLEDGE_RELEASE_ACTIVATE_FAILED" as const,
  };
  if (
    !isKnowledgeCatalogUuid(command.release.id) ||
    !isKnowledgeCatalogUuid(command.auditId)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_ROW_INVALID",
      "releaseId 与 auditId 必须是 UUID。",
    );
  }
  if (
    command.tenantId !== command.release.tenantId ||
    command.clinicId !== command.release.clinicId
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_CROSS_SCOPE_REFERENCE",
      "不得发布其他租户或诊所的知识批次。",
    );
  }
  if (
    command.actorId === command.release.importedBy &&
    !isClinicAuthoredFirstParty(command.release)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      "知识导入者不得发布自己导入的批次。",
    );
  }
  if (command.release.reviewStatus !== "APPROVED") {
    return failed(
      failBase,
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      "发布前必须先审核为 APPROVED，不得从 DRAFT 直接发布。",
    );
  }
  if (command.release.status !== "STAGED") {
    return failed(
      failBase,
      "KNOWLEDGE_REVIEW_STATE_INVALID",
      "只有已审核的 STAGED 批次可以发布为本诊所参考。",
    );
  }
  if (
    !hasValidKnowledgeReleaseSource(
      command.release,
      new Date(command.publishedAt),
      true,
    )
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
      "发布前须具备有效原件/许可/版本及显式审核；合成与官方身份不得混用。 ",
    );
  }
  const uniqueness = evaluateKnowledgeDatasetUniqueness({
    existing: command.existingActive,
    next: {
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      datasetId: command.release.datasetId,
      status: "ACTIVE",
    },
  });
  if (!uniqueness.ok) {
    return failed(
      failBase,
      uniqueness.code as KnowledgeReviewFailureCode,
      uniqueness.message,
    );
  }
  const release: KnowledgeReviewReleaseRecord = {
    ...command.release,
    status: "ACTIVE",
    reviewStatus: "APPROVED",
  };
  return {
    ok: true,
    release,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_RELEASE_ACTIVATED",
      releaseId: command.release.id,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.release.datasetId,
      contentSha256: command.release.contentSha256,
      rowCount: command.release.rowCount,
      failureCode: null,
      recordedAt: command.publishedAt,
    },
  };
}

export function revokeKnowledgeRelease(
  command: RevokeKnowledgeReleaseCommand,
): KnowledgeReviewResult {
  const failBase = {
    auditId: command.auditId,
    tenantId: command.tenantId,
    clinicId: command.clinicId,
    releaseId: command.release.id,
    actorId: command.actorId,
    actorRole: command.actorRole,
    correlationId: command.correlationId,
    datasetId: command.release.datasetId,
    recordedAt: command.revokedAt,
    eventType: "KNOWLEDGE_RELEASE_REVOKE_FAILED" as const,
  };
  if (
    !isKnowledgeCatalogUuid(command.release.id) ||
    !isKnowledgeCatalogUuid(command.auditId)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_ROW_INVALID",
      "releaseId 与 auditId 必须是 UUID。",
    );
  }
  if (
    command.tenantId !== command.release.tenantId ||
    command.clinicId !== command.release.clinicId
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_CROSS_SCOPE_REFERENCE",
      "不得撤回其他租户或诊所的知识批次。",
    );
  }
  if (
    command.actorId === command.release.importedBy &&
    !isClinicAuthoredFirstParty(command.release)
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      "知识导入者不得撤回自己导入的批次。",
    );
  }
  if (
    command.release.status !== "ACTIVE" ||
    command.release.reviewStatus !== "APPROVED"
  ) {
    return failed(
      failBase,
      "KNOWLEDGE_REVIEW_STATE_INVALID",
      "只有已发布的 ACTIVE + APPROVED 批次可以撤回。",
    );
  }
  const release: KnowledgeReviewReleaseRecord = {
    ...command.release,
    status: "REVOKED",
    reviewStatus: "APPROVED",
  };
  return {
    ok: true,
    release,
    audit: {
      id: command.auditId,
      tenantId: command.tenantId,
      clinicId: command.clinicId,
      eventType: "KNOWLEDGE_RELEASE_REVOKED",
      releaseId: command.release.id,
      actorId: command.actorId,
      actorRole: command.actorRole,
      correlationId: command.correlationId,
      datasetId: command.release.datasetId,
      contentSha256: command.release.contentSha256,
      rowCount: command.release.rowCount,
      failureCode: null,
      recordedAt: command.revokedAt,
    },
  };
}
