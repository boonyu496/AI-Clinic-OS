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
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { StaffRosterViewReader } from "../ports/staff-roster-view-reader.js";
import type { WorkspaceCapabilityScopeReader } from "../ports/workspace-capability-scope-reader.js";

export interface ClinicAdminRouteOptions {
  clinicProfileReadPort?: ClinicProfileReadPort;
  staffRosterViewReader?: StaffRosterViewReader;
  workspaceCapabilityScopeReader?: WorkspaceCapabilityScopeReader;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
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
      "CLINIC_ADMIN_ACCESS_FORBIDDEN",
      "无权查看当前诊所的管理信息。",
      false,
    );
  }
}

async function resolveAuthorizedContext(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
  action: AuthorizationAction,
): Promise<ResourceScope> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "CLINIC_ADMIN_IDENTITY_UNCONFIGURED",
    "诊所管理身份校验尚未配置，系统不会访问管理信息来源。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINIC_ADMIN_AUTHORIZATION_UNCONFIGURED",
    "诊所管理授权服务尚未配置，系统不会访问管理信息来源。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  return context;
}

export function registerClinicAdminRoutes(
  app: FastifyInstance,
  options: ClinicAdminRouteOptions,
): void {
  app.get("/v1/clinic-admin/profile", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_PROFILE_READ,
    );
    const reader = requireConfigured(
      options.clinicProfileReadPort,
      "CLINIC_PROFILE_READER_UNCONFIGURED",
      "诊所资料读取来源尚未配置。",
    );
    const profile = await reader.read(context);
    return { data: { profile }, correlationId: request.id };
  });

  app.get("/v1/clinic-admin/staff", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_STAFF_ROSTER_READ,
    );
    const reader = requireConfigured(
      options.staffRosterViewReader,
      "STAFF_ROSTER_READER_UNCONFIGURED",
      "工作人员名单读取来源尚未配置。",
    );
    const staff = await reader.read(context);
    return { data: { staff }, correlationId: request.id };
  });

  app.get("/v1/clinic-admin/capability-scope", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ,
    );
    const reader = requireConfigured(
      options.workspaceCapabilityScopeReader,
      "WORKSPACE_CAPABILITY_SCOPE_READER_UNCONFIGURED",
      "工作台能力范围读取来源尚未配置。",
    );
    const capabilityScope = await reader.read(context);
    return { data: { capabilityScope }, correlationId: request.id };
  });
}
