import {
  publishKnowledgeRelease,
  reviewKnowledgeRelease,
  revokeKnowledgeRelease,
  type KnowledgeReviewDecision,
  type KnowledgeReviewResult,
} from "./knowledge-review.js";
import {
  isKnowledgeCatalogUuid,
  isKnowledgeWriteOutcomeUnknownError,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeWesternIngestionFailureCode,
} from "./knowledge-western-ingestion.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";

const reviewUnknownMessage =
  "知识审核提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。";
const publishUnknownMessage =
  "知识发布提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。";
const revokeUnknownMessage =
  "知识撤回提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。";
const reviewUnchangedMessage =
  "知识审核审计写入失败，未改变批次状态。手工病历和开方仍可用。";
const publishUnchangedMessage =
  "知识发布审计写入失败，未改变批次状态。手工病历和开方仍可用。";
const revokeUnchangedMessage =
  "知识撤回审计写入失败，未改变批次状态。手工病历和开方仍可用。";

function unknownResult(
  staged: Extract<KnowledgeReviewResult, { ok: true }>,
  code:
    | "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN"
    | "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN"
    | "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN",
  message: string,
): Extract<KnowledgeReviewResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: staged.audit,
  };
}

function auditFailedResult(
  staged: Extract<KnowledgeReviewResult, { ok: true }>,
  eventType:
    | "KNOWLEDGE_RELEASE_REVIEW_FAILED"
    | "KNOWLEDGE_RELEASE_ACTIVATE_FAILED"
    | "KNOWLEDGE_RELEASE_REVOKE_FAILED",
  code:
    | "KNOWLEDGE_REVIEW_AUDIT_FAILED"
    | "KNOWLEDGE_PUBLISH_AUDIT_FAILED"
    | "KNOWLEDGE_REVOKE_AUDIT_FAILED",
  message: string,
): Extract<KnowledgeReviewResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: {
      ...staged.audit,
      eventType,
      failureCode: code,
      contentSha256: null,
      rowCount: 0,
    },
  };
}

async function confirmStagedWrite(
  repository: KnowledgeReferenceCatalogRepository,
  staged: Extract<KnowledgeReviewResult, { ok: true }>,
): Promise<boolean> {
  const current = await repository.getRelease({
    tenantId: staged.release.tenantId,
    clinicId: staged.release.clinicId,
    releaseId: staged.release.id,
  });
  const audits = await repository.listAudits({
    tenantId: staged.release.tenantId,
    clinicId: staged.release.clinicId,
  });
  const confirmed = audits.find((row) => row.id === staged.audit.id);
  return (
    current !== null &&
    current.status === staged.release.status &&
    current.reviewStatus === staged.release.reviewStatus &&
    confirmed !== undefined &&
    confirmed.eventType === staged.audit.eventType &&
    confirmed.failureCode === null &&
    confirmed.actorId === staged.audit.actorId &&
    confirmed.releaseId === staged.audit.releaseId
  );
}

async function persistOrReconcile(input: {
  repository: KnowledgeReferenceCatalogRepository;
  staged: Extract<KnowledgeReviewResult, { ok: true }>;
  save: () => Promise<void>;
  failedEvent:
    | "KNOWLEDGE_RELEASE_REVIEW_FAILED"
    | "KNOWLEDGE_RELEASE_ACTIVATE_FAILED"
    | "KNOWLEDGE_RELEASE_REVOKE_FAILED";
  auditFailedCode:
    | "KNOWLEDGE_REVIEW_AUDIT_FAILED"
    | "KNOWLEDGE_PUBLISH_AUDIT_FAILED"
    | "KNOWLEDGE_REVOKE_AUDIT_FAILED";
  unknownCode:
    | "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN"
    | "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN"
    | "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN";
  unchangedMessage: string;
  unknownMessage: string;
}): Promise<KnowledgeReviewResult> {
  try {
    await input.save();
    return input.staged;
  } catch (error) {
    if (isKnowledgeWriteOutcomeUnknownError(error)) {
      if (await confirmStagedWrite(input.repository, input.staged)) {
        return input.staged;
      }
      return unknownResult(
        input.staged,
        input.unknownCode,
        input.unknownMessage,
      );
    }
    const failureAudit: KnowledgeIngestionAuditRecord = {
      ...input.staged.audit,
      eventType: input.failedEvent,
      failureCode:
        input.auditFailedCode as KnowledgeWesternIngestionFailureCode,
      contentSha256: null,
      rowCount: 0,
    };
    try {
      await input.repository.persistAudit(failureAudit);
    } catch {
      if (await confirmStagedWrite(input.repository, input.staged)) {
        return input.staged;
      }
      return unknownResult(
        input.staged,
        input.unknownCode,
        input.unknownMessage,
      );
    }
    if (await confirmStagedWrite(input.repository, input.staged)) {
      return unknownResult(
        input.staged,
        input.unknownCode,
        input.unknownMessage,
      );
    }
    return auditFailedResult(
      input.staged,
      input.failedEvent,
      input.auditFailedCode,
      input.unchangedMessage,
    );
  }
}

export async function reviewClinicKnowledgeRelease(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  reviewedAt: string;
  decision: KnowledgeReviewDecision;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<KnowledgeReviewResult> {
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
        eventType: "KNOWLEDGE_RELEASE_REVIEW_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.reviewedAt,
      },
    };
  }
  const release = await input.repository.getRelease({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    releaseId: input.releaseId,
  });
  if (!release) {
    const result: KnowledgeReviewResult = {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "未找到本诊所的知识批次。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_REVIEW_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.reviewedAt,
      },
    };
    await input.repository.persistAudit(result.audit);
    return result;
  }
  const identityRows = await input.repository.listIdentityRows({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    releaseId: input.releaseId,
  });
  const staged = reviewKnowledgeRelease({
    release,
    identityRows,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    correlationId: input.correlationId,
    auditId: input.auditId,
    reviewedAt: input.reviewedAt,
    decision: input.decision,
  });
  if (!staged.ok) {
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  return persistOrReconcile({
    repository: input.repository,
    staged,
    save: () =>
      input.repository.saveReviewedRelease({
        release: staged.release,
        audit: staged.audit,
      }),
    failedEvent: "KNOWLEDGE_RELEASE_REVIEW_FAILED",
    auditFailedCode: "KNOWLEDGE_REVIEW_AUDIT_FAILED",
    unknownCode: "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
    unchangedMessage: reviewUnchangedMessage,
    unknownMessage: reviewUnknownMessage,
  });
}

export async function publishClinicKnowledgeRelease(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  publishedAt: string;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<KnowledgeReviewResult> {
  const release = await input.repository.getRelease({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    releaseId: input.releaseId,
  });
  if (!release) {
    const result: KnowledgeReviewResult = {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "未找到本诊所的知识批次。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_ACTIVATE_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.publishedAt,
      },
    };
    await input.repository.persistAudit(result.audit);
    return result;
  }
  const existingActive = await input.repository.listActiveDatasets({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const staged = publishKnowledgeRelease({
    release,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    correlationId: input.correlationId,
    auditId: input.auditId,
    publishedAt: input.publishedAt,
    existingActive,
  });
  if (!staged.ok) {
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  return persistOrReconcile({
    repository: input.repository,
    staged,
    save: () =>
      input.repository.savePublishedRelease({
        release: staged.release,
        audit: staged.audit,
      }),
    failedEvent: "KNOWLEDGE_RELEASE_ACTIVATE_FAILED",
    auditFailedCode: "KNOWLEDGE_PUBLISH_AUDIT_FAILED",
    unknownCode: "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN",
    unchangedMessage: publishUnchangedMessage,
    unknownMessage: publishUnknownMessage,
  });
}

export async function revokeClinicKnowledgeRelease(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  revokedAt: string;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<KnowledgeReviewResult> {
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
        eventType: "KNOWLEDGE_RELEASE_REVOKE_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.revokedAt,
      },
    };
  }
  const existingAudit = (
    await input.repository.listAudits({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
    })
  ).find((row) => row.id === input.auditId);
  const release = await input.repository.getRelease({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    releaseId: input.releaseId,
  });
  if (existingAudit) {
    const sameSuccessfulRevoke =
      existingAudit.eventType === "KNOWLEDGE_RELEASE_REVOKED" &&
      existingAudit.releaseId === input.releaseId &&
      existingAudit.actorId === input.actorId &&
      existingAudit.failureCode === null &&
      release?.status === "REVOKED" &&
      release.reviewStatus === "APPROVED";
    if (sameSuccessfulRevoke && release) {
      return { ok: true, release, audit: existingAudit };
    }
    return {
      ok: false,
      code: "KNOWLEDGE_ID_CONFLICT",
      message: "同一 auditId 已用于不同知识操作，不得改状态或补写审计。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_REVOKE_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: existingAudit.datasetId,
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ID_CONFLICT",
        recordedAt: input.revokedAt,
      },
    };
  }
  if (!release) {
    const result: KnowledgeReviewResult = {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "未找到本诊所的知识批次。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_RELEASE_REVOKE_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.revokedAt,
      },
    };
    await input.repository.persistAudit(result.audit);
    return result;
  }
  const staged = revokeKnowledgeRelease({
    release,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    correlationId: input.correlationId,
    auditId: input.auditId,
    revokedAt: input.revokedAt,
  });
  if (!staged.ok) {
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  return persistOrReconcile({
    repository: input.repository,
    staged,
    save: () =>
      input.repository.saveRevokedRelease({
        release: staged.release,
        audit: staged.audit,
      }),
    failedEvent: "KNOWLEDGE_RELEASE_REVOKE_FAILED",
    auditFailedCode: "KNOWLEDGE_REVOKE_AUDIT_FAILED",
    unknownCode: "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN",
    unchangedMessage: revokeUnchangedMessage,
    unknownMessage: revokeUnknownMessage,
  });
}
