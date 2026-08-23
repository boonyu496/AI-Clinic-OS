import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface InternalWorkspaceRouteOptions {
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

type WorkspaceShellDefinition =
  | {
      id: "platform-admin";
      route: "/platform-admin";
      action: null;
    }
  | {
      id: "clinic-admin" | "doctor" | "nurse";
      route: "/clinic-admin" | "/doctor" | "/nurse";
      action: AuthorizationAction;
    };

const workspaceShells: Record<string, WorkspaceShellDefinition> = {
  "platform-admin": {
    id: "platform-admin",
    route: "/platform-admin",
    action: null,
  },
  "clinic-admin": {
    id: "clinic-admin",
    route: "/clinic-admin",
    action: authorizationActionIds.CLINIC_ADMIN_WORKSPACE_SHELL_READ,
  },
  doctor: {
    id: "doctor",
    route: "/doctor",
    action: authorizationActionIds.DOCTOR_WORKSPACE_SHELL_READ,
  },
  nurse: {
    id: "nurse",
    route: "/nurse",
    action: authorizationActionIds.NURSE_WORKSPACE_SHELL_READ,
  },
};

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

function workspaceShell(request: FastifyRequest): WorkspaceShellDefinition {
  const workspace = (request.params as { workspace?: unknown }).workspace;
  const shell =
    typeof workspace === "string" && Object.hasOwn(workspaceShells, workspace)
      ? workspaceShells[workspace]
      : null;
  if (!shell) {
    throw new AppError(
      404,
      "INTERNAL_WORKSPACE_NOT_FOUND",
      "内部工作台不存在。",
      false,
    );
  }
  return shell;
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
      "INTERNAL_WORKSPACE_ACCESS_FORBIDDEN",
      "无权进入当前诊所的内部工作台。",
      false,
    );
  }
}

export function registerInternalWorkspaceRoutes(
  app: FastifyInstance,
  options: InternalWorkspaceRouteOptions,
): void {
  app.get("/v1/internal-workspaces/:workspace", async (request) => {
    const shell = workspaceShell(request);
    if (shell.action === null) {
      throw new AppError(
        503,
        "PLATFORM_ADMIN_IDENTITY_UNCONFIGURED",
        "平台管理员身份模型尚未配置。",
        false,
      );
    }
    const context = requestContext(request);
    const principalResolver = requireConfigured(
      options.principalResolver,
      "INTERNAL_WORKSPACE_IDENTITY_UNCONFIGURED",
      "内部工作台身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "INTERNAL_WORKSPACE_AUTHORIZATION_UNCONFIGURED",
      "内部工作台授权服务尚未配置。",
    );
    const principal = await principalResolver.resolve(request);
    requireAllowed(authorizationService, principal, shell.action, context);

    return {
      data: {
        workspace: {
          id: shell.id,
          route: shell.route,
          state: "PROTECTED_SHELL" as const,
        },
      },
      correlationId: request.id,
    };
  });
}
