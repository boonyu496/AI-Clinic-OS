import type { FastifyInstance, FastifyRequest } from "fastify";
import { FollowUpApplicationService } from "../application/follow-up-application-service.js";
import {
  followUpCancellationInputSchema,
  followUpCompleteInputSchema,
  followUpCreateInputSchema,
  followUpListQuerySchema,
} from "../domain/follow-up.js";
import {
  authorizationActionCatalog,
  authorizationActionIds,
} from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { FollowUpAuditRepository } from "../ports/follow-up-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface FollowUpRouteOptions {
  enabled: boolean;
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService: AuthorizationService;
  auditRepository?: FollowUpAuditRepository;
  now?: () => Date;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function context(request: FastifyRequest): ResourceScope {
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

function followUpId(request: FastifyRequest): string {
  const value = (request.params as { followUpId?: unknown }).followUpId;
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw new AppError(400, "VALIDATION_ERROR", "随访标识不正确。", false);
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

function actorRole(
  principal: AuthenticatedPrincipal,
  scope: ResourceScope,
  action: AuthorizationAction,
) {
  const allowedRoles = authorizationActionCatalog[action].allowedRoles;
  const role = principal.roleAssignments.find(
    (assignment) =>
      assignment.active &&
      assignment.tenantId === scope.tenantId &&
      assignment.clinicId === scope.clinicId &&
      allowedRoles.includes(assignment.role),
  )?.role;
  if (!role) {
    throw new AppError(
      403,
      "FOLLOW_UP_ACCESS_FORBIDDEN",
      "无权访问当前诊所的随访。",
      false,
    );
  }
  return role;
}

async function authorize(
  request: FastifyRequest,
  options: FollowUpRouteOptions,
  action: AuthorizationAction,
) {
  if (!options.enabled) {
    throw new AppError(
      503,
      "FOLLOW_UP_MODULE_DISABLED",
      "当前诊所未启用随访模块。",
      false,
    );
  }
  const resourceScope = context(request);
  const resolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "员工身份校验尚未配置。",
  );
  const principal = await resolver.resolve(request);
  const decision = options.authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "FOLLOW_UP_ACCESS_FORBIDDEN",
      "无权访问当前诊所的随访。",
      false,
    );
  }
  return {
    context: resourceScope,
    actorId: principal.id,
    actorRole: actorRole(principal, resourceScope, action),
    correlationId: request.id,
  };
}

function service(options: FollowUpRouteOptions): FollowUpApplicationService {
  return new FollowUpApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "FOLLOW_UP_GATEWAY_UNCONFIGURED",
      "随访临床平台能力尚未配置。",
    ),
    auditRepository: requireConfigured(
      options.auditRepository,
      "FOLLOW_UP_AUDIT_UNCONFIGURED",
      "随访审计尚未配置。",
    ),
    ...(options.now ? { now: options.now } : {}),
  });
}

export function registerFollowUpRoutes(
  app: FastifyInstance,
  options: FollowUpRouteOptions,
): void {
  app.get("/v1/follow-ups", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.FOLLOW_UP_READ,
    );
    const followUps = await service(options).list(
      actor,
      followUpListQuerySchema.parse(request.query),
    );
    return { data: { followUps }, correlationId: request.id };
  });

  app.post("/v1/follow-ups", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.FOLLOW_UP_CREATE,
    );
    const followUp = await service(options).create(
      actor,
      followUpCreateInputSchema.parse(request.body),
      idempotencyKey(request),
    );
    return { data: { followUp }, correlationId: request.id };
  });

  app.post("/v1/follow-ups/:followUpId/complete", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.FOLLOW_UP_COMPLETE,
    );
    const input = followUpCompleteInputSchema.parse(request.body);
    const followUp = await service(options).transition(
      actor,
      followUpId(request),
      { targetStatus: "completed", expectedVersion: input.expectedVersion },
      idempotencyKey(request),
    );
    return { data: { followUp }, correlationId: request.id };
  });

  app.post("/v1/follow-ups/:followUpId/cancel", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.FOLLOW_UP_CANCEL,
    );
    const input = followUpCancellationInputSchema.parse(request.body);
    const followUp = await service(options).transition(
      actor,
      followUpId(request),
      {
        targetStatus: "cancelled",
        expectedVersion: input.expectedVersion,
        cancellationCode: input.cancellationCode,
      },
      idempotencyKey(request),
    );
    return { data: { followUp }, correlationId: request.id };
  });
}
