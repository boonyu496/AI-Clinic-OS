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
import {
  ambiguousHerbCodes,
  clinicAuthoredFormulaRoles,
  KnowledgeClinicFormulaGuardError,
  KnowledgeClinicFormulaIdempotencyConflictError,
  KnowledgeClinicFormulaWritePendingError,
  type ClinicFormulaOperationReceipt,
  type ClinicFormulaWriteIntent,
} from "../domain/knowledge-clinic-formula.js";
import type { StageClinicAuthoredFormulaResult } from "../domain/knowledge-clinic-formula.js";
import { parsePositiveDecimalAmount } from "../domain/drug-dose.js";
import { isKnowledgeCatalogUuid } from "../domain/knowledge-western-ingestion.js";
import { tcmProcessingCodes } from "../domain/tcm-processing.js";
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

const compositionItemSchema = z.object({
  herbCode: z.string().min(1).max(32),
  role: z.enum(clinicAuthoredFormulaRoles),
  sourceReleaseId: z.string().uuid(),
  sourceRowId: z.string().uuid(),
  sourceVersionLabel: z.string().min(1).max(64),
  amountG: z
    .string()
    .max(32)
    .optional()
    .refine(
      (value) =>
        value === undefined || parsePositiveDecimalAmount(value) !== null,
      "用量必须是大于 0 的十进制克数，不得使用默认 9g。",
    ),
  processing: z.enum(tcmProcessingCodes).optional(),
});

const authorBodySchema = z.object({
  releaseId: z.string().uuid(),
  auditId: z.string().uuid(),
  formulaCode: z.string().min(3).max(32),
  formulaName: z.string().min(1).max(64),
  composition: z.array(compositionItemSchema).min(1).max(12),
});

function pendingWriteDto(pending: ClinicFormulaWriteIntent | null) {
  if (!pending) return null;
  return {
    status: pending.status,
    auditId: pending.auditId,
    releaseId: pending.releaseId,
    payloadHash: pending.payloadHash,
    actorId: pending.actorId,
    formulaCode: pending.formulaCode,
    createdAt: pending.createdAt,
  };
}

function receiptDto(receipt: ClinicFormulaOperationReceipt | null) {
  if (!receipt) return null;
  return {
    auditId: receipt.auditId,
    releaseId: receipt.releaseId,
    payloadHash: receipt.payloadHash,
    status: receipt.status,
    formulaCode: receipt.formulaCode,
    createdAt: receipt.createdAt,
    actorId: receipt.actorId,
  };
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
      "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
      "无权录入、审核或发布当前诊所的知识参考。",
      false,
    );
  }
}

function requireIdempotencyKey(request: FastifyRequest, auditId: string): void {
  const header = firstHeader(request.headers["idempotency-key"]);
  if (!header) {
    throw new AppError(
      400,
      "KNOWLEDGE_ROW_INVALID",
      "诊所自有方剂写入必须携带与 auditId 一致的 Idempotency-Key。",
      false,
    );
  }
  if (header !== auditId) {
    throw new AppError(
      409,
      "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT",
      "Idempotency-Key 必须与请求体 auditId 一致。",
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

function releaseDto(
  result: Extract<StageClinicAuthoredFormulaResult, { ok: true }>,
) {
  return {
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
    replayed: Boolean(result.replayed),
    isPatientRecord: false,
    isL4: false,
  };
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
    const ambiguous = ambiguousHerbCodes(herbs);
    return {
      data: {
        herbs: herbs.map((herb) => ({
          ...herb,
          kind: "herb" as const,
          ambiguousCode: ambiguous.has(herb.code),
        })),
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });

  app.get("/v1/knowledge/clinic-formulas/pending-write", async (request) => {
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
      authorizationActionIds.KNOWLEDGE_CLINIC_FORMULA_AUTHOR,
      context,
    );
    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。手工病历和开方仍可用。",
    );
    const pendingWrite =
      await repository.findClinicFormulaPendingWrite(context);
    const ownLatestReceipt = await repository.findOwnClinicFormulaLatestReceipt(
      {
        ...context,
        actorId: principal.id,
      },
    );
    return {
      data: {
        pendingWrite: pendingWriteDto(pendingWrite),
        isOwn: pendingWrite?.actorId === principal.id,
        ownLatestReceipt: receiptDto(ownLatestReceipt),
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });

  app.get(
    "/v1/knowledge/clinic-formulas/operations/:auditId",
    async (request) => {
      const context = requestContext(request);
      const params = z
        .object({ auditId: z.string().uuid() })
        .parse(request.params);
      const query = z
        .object({
          releaseId: z.string().uuid(),
          payloadHash: z.string().length(64),
        })
        .parse(request.query);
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
      const receipt = await repository.findClinicFormulaReceipt({
        ...context,
        actorId: principal.id,
        auditId: params.auditId,
      });
      const pendingWrite =
        await repository.findClinicFormulaPendingWrite(context);
      if (
        !receipt ||
        receipt.releaseId !== query.releaseId ||
        receipt.payloadHash !== query.payloadHash
      ) {
        return {
          data: {
            receipt: {
              auditId: params.auditId,
              releaseId: query.releaseId,
              payloadHash: query.payloadHash,
              status: "OUTCOME_UNKNOWN" as const,
            },
            pendingWrite: pendingWriteDto(pendingWrite),
            isOwn: pendingWrite?.actorId === principal.id,
            ownLatestReceipt: receiptDto(receipt),
            isPatientRecord: false,
            isL4: false,
          },
          correlationId: request.id,
        };
      }
      return {
        data: {
          receipt: {
            auditId: receipt.auditId,
            releaseId: receipt.releaseId,
            payloadHash: receipt.payloadHash,
            status: receipt.status,
            formulaCode: receipt.formulaCode,
            createdAt: receipt.createdAt,
          },
          pendingWrite: pendingWriteDto(pendingWrite),
          isOwn: pendingWrite?.actorId === principal.id,
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/knowledge/clinic-formulas/operations/:auditId/reconcile",
    async (request) => {
      const context = requestContext(request);
      const params = z
        .object({ auditId: z.string().uuid() })
        .parse(request.params);
      const body = z
        .object({
          releaseId: z.string().uuid(),
          payloadHash: z.string().length(64),
        })
        .parse(request.body);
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
      const existing = await repository.findClinicFormulaReceipt({
        ...context,
        actorId: principal.id,
        auditId: params.auditId,
      });
      const pendingWrite =
        await repository.findClinicFormulaPendingWrite(context);
      try {
        const receipt = await repository.confirmClinicFormulaAbsent({
          ...context,
          actorId: principal.id,
          actorRole: "DOCTOR",
          auditId: params.auditId,
          releaseId: body.releaseId,
          payloadHash: body.payloadHash,
          formulaCode: existing?.formulaCode ?? pendingWrite?.formulaCode ?? "",
          formulaName: existing?.formulaName ?? "",
          correlationId: String(request.id),
          recordedAt: (options.now?.() ?? new Date()).toISOString(),
        });
        const nextPending =
          await repository.findClinicFormulaPendingWrite(context);
        return {
          data: {
            receipt: receiptDto(receipt),
            pendingWrite: pendingWriteDto(nextPending),
            isOwn: nextPending?.actorId === principal.id,
            isPatientRecord: false,
            isL4: false,
          },
          correlationId: request.id,
        };
      } catch (error) {
        if (error instanceof KnowledgeClinicFormulaIdempotencyConflictError) {
          throw new AppError(409, error.code, error.message, false);
        }
        if (error instanceof KnowledgeClinicFormulaWritePendingError) {
          throw new AppError(409, error.code, error.message, false);
        }
        if (error instanceof KnowledgeClinicFormulaGuardError) {
          throw new AppError(409, error.code, error.message, false);
        }
        throw new AppError(
          503,
          "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
          "诊所自有方剂对账结果无法确认，请按原 auditId、releaseId 与 payloadHash 核对操作回执，不要换新键盲重试。手工病历和开方仍可用。",
          false,
        );
      }
    },
  );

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
    requireIdempotencyKey(request, body.auditId);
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
        composition: body.composition.map((part) => ({
          herbCode: part.herbCode,
          role: part.role,
          sourceReleaseId: part.sourceReleaseId,
          sourceRowId: part.sourceRowId,
          sourceVersionLabel: part.sourceVersionLabel,
          ...(part.amountG ? { amountG: part.amountG } : {}),
          ...(part.processing ? { processing: part.processing } : {}),
        })),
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
        data: releaseDto(result),
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
        "诊所自有方剂提交结果无法确认，请按原 auditId、releaseId 与 payloadHash 核对操作回执，不要换新键盲重试。手工病历和开方仍可用。",
        false,
      );
    }
  });
}
