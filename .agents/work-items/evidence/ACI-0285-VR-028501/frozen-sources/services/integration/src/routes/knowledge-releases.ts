import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import type { KnowledgeReviewResult } from "../domain/knowledge-review.js";
import {
  publishClinicKnowledgeRelease,
  reviewClinicKnowledgeRelease,
  revokeClinicKnowledgeRelease,
} from "../domain/knowledge-review-entry.js";
import { isKnowledgeCatalogUuid } from "../domain/knowledge-western-ingestion.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface KnowledgeReleaseRouteOptions {
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  now?: () => Date;
}

const reviewBodySchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  auditId: z.string().uuid(),
});

const publishBodySchema = z.object({
  auditId: z.string().uuid(),
});

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) {
    throw new AppError(503, code, message, false);
  }
  return value;
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
      "无权审核或发布当前诊所的知识参考批次。",
      false,
    );
  }
}

function knowledgeWriteHttpError(
  result: Extract<KnowledgeReviewResult, { ok: false }>,
): AppError {
  if (
    result.code === "KNOWLEDGE_REVIEW_NOT_AUTHORIZED" ||
    result.code === "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED" ||
    result.code === "KNOWLEDGE_CROSS_SCOPE_REFERENCE"
  ) {
    return new AppError(403, result.code, result.message, false);
  }
  if (
    result.code === "KNOWLEDGE_REVIEW_AUDIT_FAILED" ||
    result.code === "KNOWLEDGE_PUBLISH_AUDIT_FAILED" ||
    result.code === "KNOWLEDGE_REVOKE_AUDIT_FAILED" ||
    result.code === "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN" ||
    result.code === "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN" ||
    result.code === "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN"
  ) {
    return new AppError(503, result.code, result.message, false);
  }
  return new AppError(409, result.code, result.message, false);
}

function publicRelease(release: {
  id: string;
  datasetId: string;
  title: string;
  sourceKind: string;
  licenseKind: string;
  rowCount: number;
  status: string;
  reviewStatus: string;
  importedAt: string;
  reviewedAt: string | null;
  isPatientRecord: false;
}) {
  return {
    id: release.id,
    datasetId: release.datasetId,
    title: release.title,
    sourceKind: release.sourceKind,
    licenseKind: release.licenseKind,
    rowCount: release.rowCount,
    status: release.status,
    reviewStatus: release.reviewStatus,
    importedAt: release.importedAt,
    reviewedAt: release.reviewedAt,
    publishedClinicScoped: release.status === "ACTIVE",
    isPatientRecord: false as const,
    isL4: false as const,
  };
}

export function registerKnowledgeReleaseRoutes(
  app: FastifyInstance,
  options: KnowledgeReleaseRouteOptions,
): void {
  app.get("/v1/knowledge/releases", async (request) => {
    const context = requestContext(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识审核身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识审核授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    const releases = await repository.listReleases(context);
    return {
      data: {
        releases: releases.map(publicRelease),
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });

  app.get("/v1/knowledge/releases/:releaseId", async (request) => {
    const context = requestContext(request);
    const releaseId = (request.params as { releaseId: string }).releaseId;
    if (!isKnowledgeCatalogUuid(releaseId)) {
      throw new AppError(
        400,
        "KNOWLEDGE_ROW_INVALID",
        "releaseId 必须是 UUID。",
        false,
      );
    }
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识审核身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识审核授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    const release = await repository.getRelease({ ...context, releaseId });
    if (!release) {
      throw new AppError(
        404,
        "KNOWLEDGE_ROW_INVALID",
        "未找到本诊所的知识批次。",
        false,
      );
    }
    const identityRows = await repository.listIdentityRows({
      ...context,
      releaseId,
    });
    return {
      data: {
        release: publicRelease(release),
        identityRows,
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/knowledge/releases/:releaseId/review", async (request) => {
    const context = requestContext(request);
    const releaseId = (request.params as { releaseId: string }).releaseId;
    const body = reviewBodySchema.parse(request.body);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识审核身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识审核授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_REVIEW,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    try {
      const result = await reviewClinicKnowledgeRelease({
        ...context,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: String(request.id),
        releaseId,
        auditId: body.auditId,
        reviewedAt: (options.now?.() ?? new Date()).toISOString(),
        decision: body.decision,
        repository,
      });
      if (!result.ok) {
        throw knowledgeWriteHttpError(result);
      }
      return {
        data: {
          release: publicRelease(result.release),
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
        "知识审核提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。",
        false,
      );
    }
  });

  app.post("/v1/knowledge/releases/:releaseId/publish", async (request) => {
    const context = requestContext(request);
    const releaseId = (request.params as { releaseId: string }).releaseId;
    const body = publishBodySchema.parse(request.body);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识审核身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识审核授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_PUBLISH,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    try {
      const result = await publishClinicKnowledgeRelease({
        ...context,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: String(request.id),
        releaseId,
        auditId: body.auditId,
        publishedAt: (options.now?.() ?? new Date()).toISOString(),
        repository,
      });
      if (!result.ok) {
        throw knowledgeWriteHttpError(result);
      }
      return {
        data: {
          release: publicRelease(result.release),
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN",
        "知识发布提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。",
        false,
      );
    }
  });

  app.post("/v1/knowledge/releases/:releaseId/revoke", async (request) => {
    const context = requestContext(request);
    const releaseId = (request.params as { releaseId: string }).releaseId;
    const body = publishBodySchema.parse(request.body);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识审核身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识审核授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_PUBLISH,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    try {
      const result = await revokeClinicKnowledgeRelease({
        ...context,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: String(request.id),
        releaseId,
        auditId: body.auditId,
        revokedAt: (options.now?.() ?? new Date()).toISOString(),
        repository,
      });
      if (!result.ok) {
        throw knowledgeWriteHttpError(result);
      }
      return {
        data: {
          release: publicRelease(result.release),
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN",
        "知识撤回提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。",
        false,
      );
    }
  });
}
