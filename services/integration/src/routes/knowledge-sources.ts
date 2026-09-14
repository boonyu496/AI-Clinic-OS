import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  evaluateKnowledgeSourceCatalog,
  knowledgeSourceCatalogCopy,
  publicKnowledgeSource,
} from "../domain/knowledge-source-catalog.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { KnowledgeSourceCatalogRepository } from "../ports/knowledge-source-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface KnowledgeSourceRouteOptions {
  knowledgeSourceCatalogRepository?: KnowledgeSourceCatalogRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  now?: () => Date;
}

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
      "KNOWLEDGE_SOURCE_ACCESS_FORBIDDEN",
      "无权读取当前诊所的知识来源清单。",
      false,
    );
  }
}

export function registerKnowledgeSourceRoutes(
  app: FastifyInstance,
  options: KnowledgeSourceRouteOptions,
): void {
  app.get("/v1/knowledge/sources", async (request) => {
    const context = requestContext(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_SOURCE_IDENTITY_UNCONFIGURED",
      "知识来源身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_SOURCE_AUTHORIZATION_UNCONFIGURED",
      "知识来源授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_SOURCE_READ,
      context,
    );

    const repository = options.knowledgeSourceCatalogRepository;
    if (!repository) {
      return {
        data: {
          state: "unavailable",
          sources: [],
          abstention: {
            code: "KNOWLEDGE_SOURCE_UNAVAILABLE",
            message: knowledgeSourceCatalogCopy.unavailable,
          },
          isPatientRecord: false,
        },
        correlationId: request.id,
      };
    }

    const records = await repository.listForClinic(context);
    const view = evaluateKnowledgeSourceCatalog(
      records,
      options.now?.() ?? new Date(),
    );
    return {
      data: {
        state: view.state,
        sources: view.sources.map(publicKnowledgeSource),
        abstention: view.abstention,
        isPatientRecord: false,
      },
      correlationId: request.id,
    };
  });
}
