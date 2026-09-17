import {
  publishKnowledgeRelease,
  reviewKnowledgeRelease,
  type KnowledgeReviewDecision,
  type KnowledgeReviewResult,
} from "./knowledge-review.js";
import { isKnowledgeCatalogUuid } from "./knowledge-western-ingestion.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";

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
  try {
    await input.repository.saveReviewedRelease({
      release: staged.release,
      audit: staged.audit,
    });
  } catch {
    await input.repository.persistAudit({
      ...staged.audit,
      eventType: "KNOWLEDGE_RELEASE_REVIEW_FAILED",
      failureCode: "KNOWLEDGE_ROW_INVALID",
      contentSha256: null,
      rowCount: 0,
    });
    throw new Error("KNOWLEDGE_ROW_INVALID");
  }
  return staged;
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
  try {
    await input.repository.savePublishedRelease({
      release: staged.release,
      audit: staged.audit,
    });
  } catch {
    await input.repository.persistAudit({
      ...staged.audit,
      eventType: "KNOWLEDGE_RELEASE_ACTIVATE_FAILED",
      failureCode: "KNOWLEDGE_ROW_INVALID",
      contentSha256: null,
      rowCount: 0,
    });
    throw new Error("KNOWLEDGE_ROW_INVALID");
  }
  return staged;
}
