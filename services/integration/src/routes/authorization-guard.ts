import type { FastifyRequest } from "fastify";
import {
  authorizationActionDefinition,
  type AuthorizationAction,
} from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface AuthorizationGuardOptions {
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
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

export async function authorizeProtectedRequest(
  request: FastifyRequest,
  options: AuthorizationGuardOptions,
  input: {
    action: AuthorizationAction;
    identityUnconfiguredCode: string;
    identityUnconfiguredMessage: string;
    authorizationUnconfiguredCode: string;
    authorizationUnconfiguredMessage: string;
    forbiddenCode: string;
    forbiddenMessage: string;
  },
): Promise<{ principal: AuthenticatedPrincipal; scope: ResourceScope }> {
  const scope = requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
  const principalResolver = requireConfigured(
    options.principalResolver,
    input.identityUnconfiguredCode,
    input.identityUnconfiguredMessage,
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    input.authorizationUnconfiguredCode,
    input.authorizationUnconfiguredMessage,
  );
  const principal = await principalResolver.resolve(request);
  const decision = authorizationService.authorize({
    principal,
    action: input.action,
    resourceScope: scope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(403, input.forbiddenCode, input.forbiddenMessage, false);
  }
  return { principal, scope };
}

export async function authorizePlatformRequest(
  request: FastifyRequest,
  options: AuthorizationGuardOptions,
  input: {
    action: AuthorizationAction;
    identityUnconfiguredCode: string;
    identityUnconfiguredMessage: string;
    authorizationUnconfiguredCode: string;
    authorizationUnconfiguredMessage: string;
    forbiddenCode: string;
    forbiddenMessage: string;
  },
): Promise<{ principal: AuthenticatedPrincipal }> {
  if (
    authorizationActionDefinition(input.action).resourceKind !==
    "PLATFORM_OPERATIONS"
  ) {
    throw new AppError(403, input.forbiddenCode, input.forbiddenMessage, false);
  }
  const principalResolver = requireConfigured(
    options.principalResolver,
    input.identityUnconfiguredCode,
    input.identityUnconfiguredMessage,
  );
  requireConfigured(
    options.authorizationService,
    input.authorizationUnconfiguredCode,
    input.authorizationUnconfiguredMessage,
  );
  const principal = await principalResolver.resolve(request);
  const activePlatformRole = principal.roleAssignments.some(
    (assignment) => assignment.active && assignment.role === "PLATFORM_ADMIN",
  );
  if (!activePlatformRole) {
    throw new AppError(403, input.forbiddenCode, input.forbiddenMessage, false);
  }
  return { principal };
}
