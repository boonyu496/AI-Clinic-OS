import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  validateStructuredDrugInstruction,
  type StructuredDrugInstruction,
} from "../domain/knowledge-drug-instruction.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface KnowledgeDrugInstructionRouteOptions {
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  now?: () => Date;
}

const batchInstructionBodySchema = z.object({
  instructions: z.array(z.record(z.string(), z.unknown())),
  auditId: z.string().uuid(),
});

const reviewInstructionBodySchema = z.object({
  instructionId: z.string().uuid(),
  reviewStatus: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().optional(),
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
      "无权访问当前诊所的知识参考批次或说明书。",
      false,
    );
  }
}

export function registerKnowledgeDrugInstructionRoutes(
  app: FastifyInstance,
  options: KnowledgeDrugInstructionRouteOptions,
): void {
  // 1. POST /v1/knowledge/releases/:releaseId/drug-instructions
  // 导入/暂存结构化说明书批次 (初始 reviewStatus 强制为 DRAFT，仅限 STAGED+DRAFT 批次)
  app.post(
    "/v1/knowledge/releases/:releaseId/drug-instructions",
    async (request, reply) => {
      const context = requestContext(request);
      const releaseId = (request.params as { releaseId: string }).releaseId;
      const body = batchInstructionBodySchema.parse(request.body);

      const resolver = requireConfigured(
        options.principalResolver,
        "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
        "知识身份校验服务尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
        "知识授权服务尚未配置。",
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
        "知识参考仓储尚未配置。",
      );

      const release = await repository.getRelease({ ...context, releaseId });
      if (!release) {
        throw new AppError(
          404,
          "KNOWLEDGE_RELEASE_NOT_FOUND",
          "未找到指定知识参考批次。",
        );
      }
      if (release.status !== "STAGED" || release.reviewStatus !== "DRAFT") {
        throw new AppError(
          409,
          "KNOWLEDGE_RELEASE_NOT_STAGED",
          "只有处于 STAGED 且 DRAFT 状态的批次才能导入说明书。已生效或已归档批次不得追加说明书。",
        );
      }

      const instructions: StructuredDrugInstruction[] = body.instructions.map(
        (item) => {
          return validateStructuredDrugInstruction({
            ...item,
            releaseId,
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            reviewStatus: "DRAFT",
          });
        },
      );

      const nowIso = (options.now ? options.now() : new Date()).toISOString();

      await repository.saveDrugInstructions({
        releaseId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        instructions,
        audit: {
          id: body.auditId,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          eventType: "KNOWLEDGE_RELEASE_IMPORTED",
          releaseId,
          actorId: principal.id,
          actorRole:
            principal.roleAssignments.find(
              (r) =>
                r.active &&
                r.tenantId === context.tenantId &&
                r.clinicId === context.clinicId,
            )?.role ?? "DOCTOR",
          correlationId: String(request.id),
          datasetId: release.datasetId,
          contentSha256: release.contentSha256,
          rowCount: instructions.length,
          failureCode: null,
          recordedAt: nowIso,
        },
      });

      return reply.status(201).send({
        ok: true,
        releaseId,
        count: instructions.length,
        isPatientRecord: false,
        isL4: false,
      });
    },
  );

  // 2. GET /v1/knowledge/releases/:releaseId/drug-instructions
  // 列表查看批次下的说明书
  app.get(
    "/v1/knowledge/releases/:releaseId/drug-instructions",
    async (request) => {
      const context = requestContext(request);
      const releaseId = (request.params as { releaseId: string }).releaseId;

      const resolver = requireConfigured(
        options.principalResolver,
        "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
        "知识身份校验服务尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
        "知识授权服务尚未配置。",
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
        "知识参考仓储尚未配置。",
      );

      const instructions = await repository.listDrugInstructionsByRelease({
        ...context,
        releaseId,
      });

      return {
        ok: true,
        data: {
          instructions,
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    },
  );

  // 3. POST /v1/knowledge/releases/:releaseId/drug-instructions/review
  // 执业医师显式审核说明书 (严格限制 DOCTOR + PHYSICIAN，自审隔离，同事务审计)
  app.post(
    "/v1/knowledge/releases/:releaseId/drug-instructions/review",
    async (request) => {
      const context = requestContext(request);
      const releaseId = (request.params as { releaseId: string }).releaseId;
      const body = reviewInstructionBodySchema.parse(request.body);

      const resolver = requireConfigured(
        options.principalResolver,
        "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
        "知识身份校验服务尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
        "知识授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);

      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.KNOWLEDGE_RELEASE_REVIEW,
        context,
      );

      const isDoctorPhysician =
        principal.roleAssignments.some(
          (r) =>
            r.active &&
            r.tenantId === context.tenantId &&
            r.clinicId === context.clinicId &&
            r.role === "DOCTOR",
        ) &&
        principal.clinicalQualifications.some(
          (q) =>
            q.active &&
            q.tenantId === context.tenantId &&
            q.clinicId === context.clinicId &&
            q.type === "PHYSICIAN",
        );

      if (!isDoctorPhysician) {
        throw new AppError(
          403,
          "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
          "西药说明书审核必须由执业医师 (DOCTOR + PHYSICIAN) 显式执行，护士或管理员无权审核。",
          false,
        );
      }

      const repository = requireConfigured(
        options.knowledgeReferenceCatalogRepository,
        "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
        "知识参考仓储尚未配置。",
      );

      const release = await repository.getRelease({ ...context, releaseId });
      if (!release) {
        throw new AppError(
          404,
          "KNOWLEDGE_RELEASE_NOT_FOUND",
          "未找到对应批次。",
        );
      }

      if (release.importedBy && release.importedBy === principal.id) {
        throw new AppError(
          403,
          "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
          "知识导入者不得审核自己导入的批次下的说明书。",
          false,
        );
      }

      const nowIso = (options.now ? options.now() : new Date()).toISOString();
      const auditRecord = {
        id: body.auditId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        eventType:
          body.reviewStatus === "APPROVED"
            ? ("KNOWLEDGE_RELEASE_APPROVED" as const)
            : ("KNOWLEDGE_RELEASE_REJECTED" as const),
        releaseId,
        actorId: principal.id,
        actorRole: "DOCTOR" as const,
        correlationId: String(request.id),
        datasetId: release.datasetId,
        contentSha256: release.contentSha256,
        rowCount: 1,
        failureCode: null,
        recordedAt: nowIso,
      };

      let updated: StructuredDrugInstruction;
      try {
        updated = await repository.reviewDrugInstruction({
          instructionId: body.instructionId,
          releaseId,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          reviewStatus: body.reviewStatus,
          audit: auditRecord,
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError(
          503,
          "KNOWLEDGE_REVIEW_AUDIT_FAILED",
          "说明书审核审计持久化失败，状态已回滚。",
          false,
        );
      }

      return {
        ok: true,
        data: {
          instruction: updated,
          isPatientRecord: false,
          isL4: false,
        },
        correlationId: request.id,
      };
    },
  );

  // 4. GET /v1/knowledge/drugs/:drugCode/instruction
  // 查询生效西药说明书 (严格鉴权: DOCTOR + PHYSICIAN, 仅返回所属 release 为 ACTIVE+APPROVED 且自身为 APPROVED)
  app.get("/v1/knowledge/drugs/:drugCode/instruction", async (request) => {
    const context = requestContext(request);
    const drugCode = (request.params as { drugCode: string }).drugCode;

    const resolver = requireConfigured(
      options.principalResolver,
      "KNOWLEDGE_REVIEW_IDENTITY_UNCONFIGURED",
      "知识身份校验服务尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "KNOWLEDGE_REVIEW_AUTHORIZATION_UNCONFIGURED",
      "知识授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      context,
    );

    const inScope = principal.clinicMemberships.some(
      (m) =>
        m.active &&
        m.tenantId === context.tenantId &&
        m.clinicId === context.clinicId,
    );
    if (!inScope) {
      throw new AppError(
        403,
        "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
        "无权跨租户或跨诊所查询药品说明书。",
        false,
      );
    }

    const repository = requireConfigured(
      options.knowledgeReferenceCatalogRepository,
      "KNOWLEDGE_REVIEW_STORE_UNCONFIGURED",
      "知识参考仓储尚未配置。",
    );

    const instruction = await repository.findActiveDrugInstruction({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      drugCode,
    });

    if (!instruction) {
      throw new AppError(
        404,
        "DRUG_INSTRUCTION_NOT_FOUND",
        `未找到药品编码 "${drugCode}" 经医师审核生效的西药说明书。`,
        false,
      );
    }

    return {
      ok: true,
      data: {
        instruction,
        isPatientRecord: false,
        isL4: false,
      },
      correlationId: request.id,
    };
  });
}
