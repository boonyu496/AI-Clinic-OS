import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AiDraftApplicationService } from "../application/ai-draft-application-service.js";
import {
  aiDraftGenerateInputSchema,
  aiDraftReviewInputSchema,
  assertReviewInputConsistency,
} from "../domain/ai-draft.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { noteDraftInputSchema } from "../domain/clinical-note.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AiDraftRepository } from "../ports/ai-draft-repository.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface AiDraftRouteOptions {
  clinicalGateway?: ClinicalGateway;
  aiDraftRepository?: AiDraftRepository;
  aiDraftApplicationService?: AiDraftApplicationService;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const applyInputSchema = z.strictObject({
  expectedDraftVersion: z.number().int().min(1),
  note: noteDraftInputSchema,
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

function idempotencyKey(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
}

function encounterId(request: FastifyRequest): string {
  const value = (request.params as { encounterId?: unknown }).encounterId;
  if (typeof value !== "string" || !/^[A-Za-z0-9.-]{1,64}$/.test(value)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Encounter 标识不正确。",
      false,
    );
  }
  return value;
}

function aiDraftId(request: FastifyRequest): string {
  const value = (request.params as { aiDraftId?: unknown }).aiDraftId;
  if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(value)) {
    throw new AppError(400, "VALIDATION_ERROR", "AI 候选标识不正确。", false);
  }
  return value;
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  if (
    authorizationService.authorize({ principal, action, resourceScope })
      .outcome === "DENY"
  ) {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前临床操作。",
      false,
    );
  }
}

async function resolveAuthorizedEncounter(
  request: FastifyRequest,
  options: AiDraftRouteOptions,
  action: AuthorizationAction,
) {
  const context = requestContext(request);
  const currentEncounterId = encounterId(request);
  const gateway = requireConfigured(
    options.clinicalGateway,
    "CLINICAL_PLATFORM_UNCONFIGURED",
    "临床数据平台尚未配置。",
  );
  const resolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "临床身份校验尚未配置。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINICAL_AUTHORIZATION_UNCONFIGURED",
    "临床授权服务尚未配置。",
  );
  const principal = await resolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const encounter = await gateway.getEncounter(context, currentEncounterId);
  return { context, encounter, principal };
}

export function registerAiDraftRoutes(
  app: FastifyInstance,
  options: AiDraftRouteOptions,
): void {
  app.post("/v1/encounters/:encounterId/ai-drafts", async (request) => {
    const { context, encounter, principal } = await resolveAuthorizedEncounter(
      request,
      options,
      authorizationActionIds.AI_DRAFT_GENERATE,
    );
    const applicationService = requireConfigured(
      options.aiDraftApplicationService,
      "AI_PROVIDER_UNCONFIGURED",
      "AI 助手未配置，仍可继续使用手工病历草稿。",
    );
    const input = aiDraftGenerateInputSchema.parse(request.body);
    const draft = await applicationService.generate({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
      doctorId: principal.id,
      idempotencyKey: idempotencyKey(request),
      correlationId: request.id,
      input,
    });
    return { data: { draft }, correlationId: request.id };
  });

  app.get("/v1/encounters/:encounterId/ai-drafts/pending", async (request) => {
    const { context, encounter, principal } = await resolveAuthorizedEncounter(
      request,
      options,
      authorizationActionIds.AI_DRAFT_READ,
    );
    const repository = requireConfigured(
      options.aiDraftRepository,
      "AI_DRAFT_WORKFLOW_UNCONFIGURED",
      "AI 候选工作流尚未配置。",
    );
    const draft = await repository.findLatestPendingDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
      actorId: principal.id,
      correlationId: request.id,
    });
    return { data: { draft: draft ?? null }, correlationId: request.id };
  });

  app.get(
    "/v1/encounters/:encounterId/ai-drafts/:aiDraftId",
    async (request) => {
      const { context, encounter, principal } =
        await resolveAuthorizedEncounter(
          request,
          options,
          authorizationActionIds.AI_DRAFT_READ,
        );
      const repository = requireConfigured(
        options.aiDraftRepository,
        "AI_DRAFT_WORKFLOW_UNCONFIGURED",
        "AI 候选工作流尚未配置。",
      );
      const draft = await repository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        aiDraftId: aiDraftId(request),
        actorId: principal.id,
        correlationId: request.id,
      });
      if (!draft)
        throw new AppError(
          404,
          "AI_DRAFT_NOT_FOUND",
          "当前接诊范围内不存在 AI 候选。",
          false,
        );
      return { data: { draft }, correlationId: request.id };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/ai-drafts/:aiDraftId/review",
    async (request) => {
      const { context, encounter, principal } =
        await resolveAuthorizedEncounter(
          request,
          options,
          authorizationActionIds.AI_DRAFT_REVIEW,
        );
      const repository = requireConfigured(
        options.aiDraftRepository,
        "AI_DRAFT_WORKFLOW_UNCONFIGURED",
        "AI 候选工作流尚未配置。",
      );
      const input = aiDraftReviewInputSchema.parse(request.body);
      try {
        assertReviewInputConsistency(input);
      } catch {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "AI 审核请求状态与修改内容不一致。",
          false,
        );
      }
      const result = await repository.reviewDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        aiDraftId: aiDraftId(request),
        actorId: principal.id,
        action: input.action,
        ...(input.reasonCode ? { reasonCode: input.reasonCode } : {}),
        ...(input.modifiedCandidate
          ? { candidateAfterReview: input.modifiedCandidate }
          : {}),
        expectedDraftVersion: input.expectedDraftVersion,
        idempotencyKey: idempotencyKey(request),
        correlationId: request.id,
      });
      return { data: result, correlationId: request.id };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/ai-drafts/:aiDraftId/apply-to-note-draft",
    async (request) => {
      const { context, encounter, principal } =
        await resolveAuthorizedEncounter(
          request,
          options,
          authorizationActionIds.AI_DRAFT_APPLY_TO_NOTE,
        );
      const applicationService = requireConfigured(
        options.aiDraftApplicationService,
        "AI_ATOMIC_APPLY_UNCONFIGURED",
        "AI 候选原子应用未配置，系统不会写入病历草稿。",
      );
      const input = applyInputSchema.parse(request.body);

      // The browser submits physician-confirmed Note Draft fields. The service
      // performs this save, the application event and AI audit in one database
      // transaction; it never maps AI candidate fields automatically.
      const result = await applicationService.applyReviewedAiDraftToNoteDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        doctorId: principal.id,
        aiDraftId: aiDraftId(request),
        expectedDraftVersion: input.expectedDraftVersion,
        idempotencyKey: idempotencyKey(request),
        correlationId: request.id,
        note: input.note,
      });
      return { data: result, correlationId: request.id };
    },
  );
}
