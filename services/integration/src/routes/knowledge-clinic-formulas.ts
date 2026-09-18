import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  authorClinicFormula,
  listApprovedClinicHerbIdentities,
} from "../domain/knowledge-clinic-formula-entry.js";
import { clinicAuthoredFormulaRoles } from "../domain/knowledge-clinic-formula.js";
import type { StageClinicAuthoredFormulaResult } from "../domain/knowledge-clinic-formula.js";
import { isKnowledgeCatalogUuid } from "../domain/knowledge-western-ingestion.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface KnowledgeClinicFormulaRouteOptions {
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  now?: () => Date;
}

const authorBodySchema = z.object({
  releaseId: z.string().uuid(),
  auditId: z.string().uuid(),
  formulaCode: z.string().min(3).max(32),
  formulaName: z.string().min(1).max(64),
  composition: z
    .array(
      z.object({
        herbCode: z.string().min(1).max(32),
        role: z.enum(clinicAuthoredFormulaRoles),
      }),
    )
    .min(1)
    .max(12),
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
      "无权录入、审核或发布当前诊所的知识参考。",
      false,
    );
  }
}

function authorHttpError(
  result: Extract<StageClinicAuthoredFormulaResult, { ok: false }>,
): AppError {
  if (
    result.code === "KNOWLEDGE_ACTOR_NOT_AUTHORIZED" ||
    result.code === "KNOWLEDGE_REVIEW_NOT_AUTHORIZED" ||
    result.code === "KNOWLEDGE_CROSS_SCOPE_REFERENCE"
  ) {
    return new AppError(403, result.code, result.message, false);
  }
  if (
    result.code === "KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED" ||
    result.code === "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN"
  ) {
    return new AppError(503, result.code, result.message, false);
  }
  return new AppError(409, result.code, result.message, false);
}

export function registerKnowledgeClinicFormulaRoutes(
  app: FastifyInstance,
  options: KnowledgeClinicFormulaRouteOptions,
): void {
  app.get("/v1/knowledge/clinic-formulas/herb-identities", async (request) => {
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
    const herbs = await listApprovedClinicHerbIdentities({
      ...context,
      repository,
    });
    return {
      data: {
        herbs,
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/knowledge/clinic-formulas", async (request) => {
    const context = requestContext(request);
    const body = authorBodySchema.parse(request.body);
    if (
      !isKnowledgeCatalogUuid(body.releaseId) ||
      !isKnowledgeCatalogUuid(body.auditId)
    ) {
      throw new AppError(
        400,
        "KNOWLEDGE_ROW_INVALID",
        "releaseId 与 auditId 必须是 UUID。",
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
      authorizationActionIds.KNOWLEDGE_CLINIC_FORMULA_AUTHOR,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    try {
      const result = await authorClinicFormula({
        ...context,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: String(request.id),
        releaseId: body.releaseId,
        auditId: body.auditId,
        authoredAt: (options.now?.() ?? new Date()).toISOString(),
        formulaCode: body.formulaCode,
        formulaName: body.formulaName,
        composition: body.composition,
        repository,
        ...(options.clinicMedicalProfileRepository
          ? {
              clinicMedicalProfileRepository:
                options.clinicMedicalProfileRepository,
            }
          : {}),
      });
      if (!result.ok) {
        throw authorHttpError(result);
      }
      return {
        data: {
          release: {
            id: result.release.id,
            datasetId: result.release.datasetId,
            title: result.release.title,
            sourceKind: result.release.sourceKind,
            licenseKind: result.release.licenseKind,
            rowCount: result.release.rowCount,
            status: result.release.status,
            reviewStatus: result.release.reviewStatus,
            importedAt: result.release.importedAt,
            reviewedAt: result.release.reviewedAt ?? null,
            publishedClinicScoped: false,
            isPatientRecord: false as const,
            isL4: false as const,
          },
          formula: {
            formulaCode: result.formula.formulaCode,
            formulaName: result.formula.formulaName,
            composition: result.formula.composition,
            sourceType: result.formula.sourceType,
            reviewStatus: result.formula.reviewStatus,
          },
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
        "诊所自有方剂提交结果无法确认，请按原 auditId 与 releaseId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。",
        false,
      );
    }
  });
}
