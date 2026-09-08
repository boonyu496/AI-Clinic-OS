import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  todayTaskBoardCopy,
  todayTaskBoardQuerySchema,
} from "../domain/today-task-board.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { TodayTaskBoardAuditRepository } from "../ports/today-task-board-audit-repository.js";
import type { TodayTaskBoardProvider } from "../ports/today-task-board-provider.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface TodayBoardRouteOptions {
  todayTaskBoardProvider?: TodayTaskBoardProvider;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  todayTaskBoardAuditRepository?: TodayTaskBoardAuditRepository;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest): ResourceScope {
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

function actorRoleOf(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): string {
  return (
    principal.roleAssignments.find(
      (item) =>
        item.active &&
        item.tenantId === context.tenantId &&
        item.clinicId === context.clinicId,
    )?.role ?? "UNKNOWN"
  );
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
      "TODAY_BOARD_ACCESS_FORBIDDEN",
      actorRoleOf(principal, resourceScope) === "UNKNOWN"
        ? todayTaskBoardCopy.aiCannotRead
        : todayTaskBoardCopy.accessForbidden,
      false,
    );
  }
}

async function appendAuditOrThrow(
  audit: TodayTaskBoardAuditRepository,
  input: Parameters<TodayTaskBoardAuditRepository["append"]>[0],
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "TODAY_BOARD_AUDIT_FAILED",
      todayTaskBoardCopy.auditFailed,
      true,
    );
  }
}

async function resolveAuthorized(
  request: FastifyRequest,
  options: TodayBoardRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  provider: TodayTaskBoardProvider;
  principal: AuthenticatedPrincipal;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "TODAY_BOARD_IDENTITY_UNCONFIGURED",
    "今日任务板身份校验尚未配置，系统不会返回待办。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "TODAY_BOARD_AUTHORIZATION_UNCONFIGURED",
    "今日任务板授权服务尚未配置，系统不会返回待办。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const provider = requireConfigured(
    options.todayTaskBoardProvider,
    "TODAY_BOARD_UNCONFIGURED",
    todayTaskBoardCopy.unconfigured,
  );
  return { context, provider, principal };
}

function requireAudit(
  options: TodayBoardRouteOptions,
): TodayTaskBoardAuditRepository {
  return requireConfigured(
    options.todayTaskBoardAuditRepository,
    "TODAY_BOARD_AUDIT_UNCONFIGURED",
    "今日任务板审计尚未配置，系统不会返回待办。",
  );
}

async function withAuditedRead<T>(
  options: TodayBoardRouteOptions,
  request: FastifyRequest,
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
  businessDate: string | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const audit = requireAudit(options);
  const base = {
    tenantId: context.tenantId,
    clinicId: context.clinicId,
    actorId: principal.id,
    actorRole: actorRoleOf(principal, context),
    correlationId: request.id,
    action: "TODAY_BOARD_READ" as const,
    ...(businessDate ? { businessDate } : {}),
    operationId: `today-board:TODAY_BOARD_READ:${request.id}`,
  };
  await appendAuditOrThrow(audit, { ...base, outcome: "ATTEMPTED" });
  try {
    const result = await work();
    await appendAuditOrThrow(audit, { ...base, outcome: "SUCCEEDED" });
    return result;
  } catch (error) {
    const failureCode =
      error instanceof AppError ? error.code : "INTERNAL_ERROR";
    try {
      await audit.append({ ...base, outcome: "FAILED", failureCode });
    } catch {
      /* 失败审计本身不可用时仍返回原始业务错误或审计失败 */
    }
    throw error;
  }
}

export function registerTodayBoardRoutes(
  app: FastifyInstance,
  options: TodayBoardRouteOptions,
): void {
  app.get("/v1/ops/today-board", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.TODAY_BOARD_READ,
    );
    const query = todayTaskBoardQuerySchema.parse(request.query);
    const board = await withAuditedRead(
      options,
      request,
      principal,
      context,
      query.date,
      () =>
        provider.listBoard(context, {
          ...(query.date ? { businessDate: query.date } : {}),
        }),
    );
    return { data: { board }, correlationId: request.id };
  });
}
