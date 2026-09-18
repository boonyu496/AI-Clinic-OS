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
  auditId: z.string().uuid().optional(),
});

const reviewInstructionBodySchema = z.object({
  instructionId: z.string().uuid(),
  reviewStatus: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().optional(),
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
  // 导入/暂存结构化说明书批次 (初始 reviewStatus 强制为 DRAFT)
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
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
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
      const auditId = body.auditId ?? crypto.randomUUID();

      await repository.saveDrugInstructions({
        releaseId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        instructions,
        audit: {
          id: auditId,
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
  // 执业医师显式审核说明书 (严格限制 DOCTOR + PHYSICIAN)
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

      const updated = await repository.reviewDrugInstruction({
        instructionId: body.instructionId,
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        reviewStatus: body.reviewStatus,
      });

      const nowIso = (options.now ? options.now() : new Date()).toISOString();
      await repository.persistAudit({
        id: crypto.randomUUID(),
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        eventType:
          body.reviewStatus === "APPROVED"
            ? "KNOWLEDGE_RELEASE_APPROVED"
            : "KNOWLEDGE_RELEASE_REJECTED",
        releaseId,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: String(request.id),
        datasetId: release.datasetId,
        contentSha256: release.contentSha256,
        rowCount: 1,
        failureCode: null,
        recordedAt: nowIso,
      });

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
  // 查询生效西药说明书 (仅返回所属 release 为 ACTIVE+APPROVED 且自身为 APPROVED)
  app.get("/v1/knowledge/drugs/:drugCode/instruction", async (request) => {
    const context = requestContext(request);
    const drugCode = (request.params as { drugCode: string }).drugCode;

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
