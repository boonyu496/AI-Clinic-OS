import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  getInternalWorkspaceShell,
  internalWorkspaceCatalog,
  type InternalWorkspaceId,
} from "../domain/authorization-workspace-shell.js";
import {
  authorizeProtectedRequest,
  type AuthorizationGuardOptions,
} from "./authorization-guard.js";

const WORKSPACE_GUARD = {
  identityUnconfiguredCode: "WORKSPACE_IDENTITY_UNCONFIGURED",
  identityUnconfiguredMessage:
    "内部工作台身份校验尚未配置，系统不会返回工作台骨架。",
  authorizationUnconfiguredCode: "WORKSPACE_AUTHORIZATION_UNCONFIGURED",
  authorizationUnconfiguredMessage:
    "内部工作台授权服务尚未配置，系统不会返回工作台骨架。",
  forbiddenCode: "WORKSPACE_ACCESS_FORBIDDEN",
  forbiddenMessage: "无权进入该内部工作台。",
} as const;

async function readWorkspaceShell(
  request: FastifyRequest,
  options: AuthorizationGuardOptions,
  workspaceId: InternalWorkspaceId,
) {
  const catalog = internalWorkspaceCatalog[workspaceId];
  await authorizeProtectedRequest(request, options, {
    action: catalog.action,
    ...WORKSPACE_GUARD,
  });
  return {
    data: { shell: getInternalWorkspaceShell(workspaceId) },
    correlationId: request.id,
  };
}

export function registerInternalWorkspaceRoutes(
  app: FastifyInstance,
  options: AuthorizationGuardOptions,
): void {
  app.get("/v1/workspaces/platform-admin", async (request) =>
    readWorkspaceShell(request, options, "platform-admin"),
  );
  app.get("/v1/workspaces/clinic-admin", async (request) =>
    readWorkspaceShell(request, options, "clinic-admin"),
  );
  app.get("/v1/workspaces/doctor", async (request) =>
    readWorkspaceShell(request, options, "doctor"),
  );
  app.get("/v1/workspaces/nurse", async (request) =>
    readWorkspaceShell(request, options, "nurse"),
  );
}
