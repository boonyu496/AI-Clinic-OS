import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  DisplayPreferencesService,
  DisplayPreferencesVersionConflictError,
  type DisplayPreferencesView,
} from "../application/display-preferences-service.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { fontSizePreferenceIds } from "../domain/display-preferences.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { DisplayPreferencesRepository } from "../ports/display-preferences-repository.js";
import { DisplayPreferencesIdempotencyConflictError } from "../ports/display-preferences-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface DisplayPreferencesRouteOptions {
  displayPreferencesRepository?: DisplayPreferencesRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const updateSchema = z.object({
  fontSize: z.enum(fontSizePreferenceIds),
  expectedVersion: z.number().int().min(0),
});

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
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

async function resolveAuthorizedScope(
  request: FastifyRequest,
  options: DisplayPreferencesRouteOptions,
  action: AuthorizationAction,
): Promise<{ context: ResourceScope; principal: AuthenticatedPrincipal }> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "DISPLAY_PREFERENCES_IDENTITY_UNCONFIGURED",
    "显示偏好身份校验尚未配置。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "DISPLAY_PREFERENCES_AUTHORIZATION_UNCONFIGURED",
    "显示偏好授权服务尚未配置。",
  );
  const principal = await principalResolver.resolve(request);
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope: context,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "DISPLAY_PREFERENCES_FORBIDDEN",
      "无权访问当前诊所的显示偏好。",
      false,
    );
  }
  return { context, principal };
}

function publicView(view: DisplayPreferencesView) {
  return {
    fontSize: view.fontSize,
    bodyFontSizePx: view.bodyPx,
    version: view.version,
    source: view.source === "SAVED" ? "PERSISTED" : "DEFAULT",
  };
}

export function registerDisplayPreferencesRoutes(
  app: FastifyInstance,
  options: DisplayPreferencesRouteOptions,
): void {
  app.get("/v1/display-preferences", async (request) => {
    const { context, principal } = await resolveAuthorizedScope(
      request,
      options,
      authorizationActionIds.DISPLAY_PREFERENCES_READ,
    );
    const repository = requireConfigured(
      options.displayPreferencesRepository,
      "DISPLAY_PREFERENCES_REPOSITORY_UNCONFIGURED",
      "显示偏好数据源尚未配置。",
    );
    const view = await new DisplayPreferencesService(repository).get({
      ...context,
      staffId: principal.id,
    });
    return { data: publicView(view), correlationId: request.id };
  });

  app.put("/v1/display-preferences", async (request) => {
    const { context, principal } = await resolveAuthorizedScope(
      request,
      options,
      authorizationActionIds.DISPLAY_PREFERENCES_WRITE,
    );
    const repository = requireConfigured(
      options.displayPreferencesRepository,
      "DISPLAY_PREFERENCES_REPOSITORY_UNCONFIGURED",
      "显示偏好数据源尚未配置。",
    );
    const body = updateSchema.parse(request.body);
    const idempotencyKey = firstHeader(request.headers["idempotency-key"]);
    if (!idempotencyKey || idempotencyKey.length > 128) {
      throw new AppError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "更新显示偏好需要有效的 Idempotency-Key。",
        false,
      );
    }
    try {
      const view = await new DisplayPreferencesService(repository).update({
        ...context,
        staffId: principal.id,
        ...body,
        idempotencyKey,
      });
      return { data: publicView(view), correlationId: request.id };
    } catch (error) {
      if (error instanceof DisplayPreferencesVersionConflictError) {
        throw new AppError(
          409,
          "DISPLAY_PREFERENCES_VERSION_CONFLICT",
          "显示偏好已由其他会话更新，请刷新后重试。",
          false,
        );
      }
      if (error instanceof DisplayPreferencesIdempotencyConflictError) {
        throw new AppError(
          409,
          "DISPLAY_PREFERENCES_IDEMPOTENCY_CONFLICT",
          "同一 Idempotency-Key 不能用于不同的显示偏好请求。",
          false,
        );
      }
      throw error;
    }
  });
}
