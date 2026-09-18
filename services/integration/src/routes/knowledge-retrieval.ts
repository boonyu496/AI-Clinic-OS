import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  indexClinicPublishedKnowledge,
  searchClinicPublishedKnowledge,
} from "../domain/knowledge-retrieval-entry.js";
import {
  assertKnowledgeDomainAllowed,
  resolveClinicKnowledgeProfile,
  toClinicMedicalProfileView,
  unconfiguredClinicMedicalProfileView,
} from "../domain/clinic-medical-profile.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type { KnowledgeEmbeddingProvider } from "../ports/knowledge-embedding-provider.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { KnowledgeRetrievalChunkRepository } from "../ports/knowledge-retrieval-chunk-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface KnowledgeRetrievalRouteOptions {
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  knowledgeRetrievalChunkRepository?: KnowledgeRetrievalChunkRepository;
  knowledgeEmbeddingProvider?: KnowledgeEmbeddingProvider;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const searchBodySchema = z.object({
  query: z.string().min(1).max(200),
  profileId: z.string().min(1).max(128).optional(),
  domain: z.string().min(1).max(64).optional(),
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
      "KNOWLEDGE_RETRIEVAL_ACCESS_FORBIDDEN",
      "无权检索当前诊所的知识参考出处。",
      false,
    );
  }
}

export function registerKnowledgeRetrievalRoutes(
  app: FastifyInstance,
  options: KnowledgeRetrievalRouteOptions,
): void {
  app.post("/v1/knowledge/search", async (request) => {
    const context = requestContext(request);
    const body = searchBodySchema.parse(request.body);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_RETRIEVAL_IDENTITY_UNCONFIGURED",
      "知识检索身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_RETRIEVAL_AUTHORIZATION_UNCONFIGURED",
      "知识检索授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RETRIEVAL_READ,
      context,
    );
    const catalog = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_RETRIEVAL_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    const medicalProfile = options.clinicMedicalProfileRepository
      ? toClinicMedicalProfileView(
          await options.clinicMedicalProfileRepository.find(context),
        )
      : unconfiguredClinicMedicalProfileView;
    const knowledgeProfile = resolveClinicKnowledgeProfile({
      view: medicalProfile,
      ...(body.profileId ? { requestedProfileId: body.profileId } : {}),
    });
    assertKnowledgeDomainAllowed({
      view: medicalProfile,
      ...(body.domain ? { domain: body.domain } : {}),
    });
    const result = await searchClinicPublishedKnowledge({
      ...context,
      query: body.query,
      profileId: knowledgeProfile.profileId,
      ...(body.domain ? { domain: body.domain } : {}),
      catalog,
      ...(options.knowledgeRetrievalChunkRepository
        ? {
            chunkRepository: options.knowledgeRetrievalChunkRepository,
          }
        : {}),
      ...(options.knowledgeEmbeddingProvider
        ? { embeddingProvider: options.knowledgeEmbeddingProvider }
        : {}),
    });
    return {
      data: result,
      correlationId: request.id,
    };
  });

  app.post("/v1/knowledge/retrieval/index", async (request) => {
    const context = requestContext(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_RETRIEVAL_IDENTITY_UNCONFIGURED",
      "知识检索身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_RETRIEVAL_AUTHORIZATION_UNCONFIGURED",
      "知识检索授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RETRIEVAL_INDEX,
      context,
    );
    const catalog = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_RETRIEVAL_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    const chunkRepository = requireConfigured(
      options.knowledgeRetrievalChunkRepository,
      "KNOWLEDGE_RETRIEVAL_INDEX_UNCONFIGURED",
      "知识检索索引仓储尚未配置。关键词检索仍可用。",
    );
    const embeddingProvider = requireConfigured(
      options.knowledgeEmbeddingProvider,
      "KNOWLEDGE_EMBEDDING_UNAVAILABLE",
      "知识向量提供方尚未配置。关键词检索仍可用，手工病历和开方不受影响。",
    );
    const indexed = await indexClinicPublishedKnowledge({
      ...context,
      catalog,
      chunkRepository,
      embeddingProvider,
    });
    return {
      data: indexed,
      correlationId: request.id,
    };
  });
}
