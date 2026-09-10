import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  getDisplayPreferences,
  updateDisplayPreferences,
  updateDisplayPreferencesInputSchema,
} from "../domain/display-preferences.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { DisplayPreferencesRepository } from "../ports/display-preferences-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface DisplayPreferencesRouteOptions {
  displayPreferencesRepository?: DisplayPreferencesRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  now?: () => Date;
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
      "DISPLAY_PREFERENCES_FORBIDDEN",
      "无权读取或更新当前诊所的显示偏好。",
      false,
    );
  }
}

function authorizedRole(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
): string {
  const match = principal.roleAssignments.find(
    (assignment) =>
      assignment.active &&
      assignment.tenantId === resourceScope.tenantId &&
      assignment.clinicId === resourceScope.clinicId,
  );
  return match?.role ?? "UNKNOWN";
}

function preferenceHash(input: {
  tenantId: string;
  clinicId: string;
  principalId: string;
  fontScale: string;
  version: number;
  idempotencyKey: string;
}): string {
  return createHash("sha256")
    .update(
      [
        "display-preference",
        input.tenantId,
        input.clinicId,
        input.principalId,
        input.fontScale,
        String(input.version),
        createHash("sha256").update(input.idempotencyKey).digest("hex"),
      ].join(":"),
    )
    .digest("hex");
}

async function resolveAuthorizedPrincipal(
  request: FastifyRequest,
  options: DisplayPreferencesRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  principal: AuthenticatedPrincipal;
  authorizationService: AuthorizationService;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "DISPLAY_PREFERENCES_IDENTITY_UNCONFIGURED",
    "显示偏好身份校验尚未配置，系统不会读写员工界面偏好。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "DISPLAY_PREFERENCES_AUTHORIZATION_UNCONFIGURED",
    "显示偏好授权服务尚未配置，系统不会读写员工界面偏好。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  return { context, principal, authorizationService };
}

export function registerDisplayPreferencesRoutes(
  app: FastifyInstance,
  options: DisplayPreferencesRouteOptions,
): void {
  app.get("/v1/display-preferences", async (request) => {
    const { context, principal } = await resolveAuthorizedPrincipal(
      request,
      options,
      authorizationActionIds.DISPLAY_PREFERENCES_READ,
    );
    const repository = requireConfigured(
      options.displayPreferencesRepository,
      "DISPLAY_PREFERENCES_UNCONFIGURED",
      "显示偏好仓储尚未配置。",
    );
    const record = await repository.findByPrincipal({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      principalId: principal.id,
    });
    return {
      data: { preferences: getDisplayPreferences(record) },
      correlationId: request.id,
    };
  });

  app.put("/v1/display-preferences", async (request) => {
    const { context, principal } = await resolveAuthorizedPrincipal(
      request,
      options,
      authorizationActionIds.DISPLAY_PREFERENCES_WRITE,
    );
    const repository = requireConfigured(
      options.displayPreferencesRepository,
      "DISPLAY_PREFERENCES_UNCONFIGURED",
      "显示偏好仓储尚未配置。",
    );
    const idempotencyKey = idempotencyKeySchema.parse(
      firstHeader(request.headers["idempotency-key"]),
    );
    const body = updateDisplayPreferencesInputSchema.parse(request.body);
    const now = options.now?.() ?? new Date();
    const preferences = await updateDisplayPreferences({
      repository,
      scope: {
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        principalId: principal.id,
      },
      fontScale: body.fontScale,
      expectedVersion: body.expectedVersion,
      idempotencyKey,
      correlationId: request.id,
      actorId: principal.id,
      actorRole: authorizedRole(principal, context),
      now,
      newId: randomUUID(),
      resourceHash: preferenceHash({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        principalId: principal.id,
        fontScale: body.fontScale,
        version: body.expectedVersion + 1,
        idempotencyKey,
      }),
    });
    return { data: { preferences }, correlationId: request.id };
  });
}
