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
import type { ProviderSecretCustody } from "../ports/provider-secret-custody.js";
import {
  ProviderSecretAuditWriteError,
  ProviderSecretConflictError,
} from "../ports/provider-secret-custody.js";
import type { ScribeConsentMaterialStore } from "../ports/clinical-scribe-consent-material.js";
import { evaluateProviderSecretSubmission } from "../domain/scribe-runtime-policy.js";
import { z } from "zod";

export interface ClinicAdminRouteOptions {
  clinicProfileReadPort?: ClinicProfileReadPort;
  staffRosterViewReader?: StaffRosterViewReader;
  workspaceCapabilityScopeReader?: WorkspaceCapabilityScopeReader;
  providerSecretCustody?: ProviderSecretCustody;
  scribeConsentMaterialStore?: ScribeConsentMaterialStore;
  providerSecretWrappingKeyHex?: string;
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
      "CLINIC_ADMIN_ACCESS_FORBIDDEN",
      "无权查看当前诊所的管理信息。",
      false,
    );
  }
}

async function resolveAuthorizedActor(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
  action: AuthorizationAction,
): Promise<{ context: ResourceScope; principal: AuthenticatedPrincipal }> {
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
  return { context, principal };
}

const providerSecretBodySchema = z
  .object({
    kind: z.enum(["ASR_TRANSCRIPTION", "LLM_NOTE_DRAFT"]),
    secret: z.string().min(8).max(256),
    processingRegion: z.literal("CN"),
    endpoint: z.string().url().max(2048).optional(),
  })
  .strict();

const consentMaterialBodySchema = z
  .object({
    version: z.string().min(1).max(96),
    displayText: z.string().min(20).max(4000),
    clinicDoctorConfirmed: z.literal(true),
  })
  .strict();

function mapSecretError(error: unknown): never {
  if (error instanceof ProviderSecretAuditWriteError) {
    throw new AppError(
      503,
      "AUDIT_WRITE_FAILED",
      "转写密钥审计写入失败，操作已回滚。",
      true,
    );
  }
  if (error instanceof ProviderSecretConflictError) {
    throw new AppError(409, error.message, "转写密钥提交被拒绝。", false);
  }
  throw error;
}

async function resolveAuthorizedContext(
  request: FastifyRequest,
  options: ClinicAdminRouteOptions,
  action: AuthorizationAction,
): Promise<ResourceScope> {
  const { context } = await resolveAuthorizedActor(request, options, action);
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

  app.get("/v1/clinic-admin/scribe-runtime", async (request) => {
    const context = await resolveAuthorizedContext(
      request,
      options,
      authorizationActionIds.PROVIDER_SECRET_MANAGE,
    );
    const custody = requireConfigured(
      options.providerSecretCustody,
      "PROVIDER_SECRET_CUSTODY_UNCONFIGURED",
      "转写密钥代管尚未配置。",
    );
    const secrets = await custody.getStatus(context);
    const material = options.scribeConsentMaterialStore
      ? await options.scribeConsentMaterialStore.getApprovedMaterial(context)
      : undefined;
    return {
      data: {
        asrConfigured: secrets.asrConfigured,
        llmConfigured: secrets.llmConfigured,
        consentApproved: Boolean(material),
        processingRegion: "CN",
        runtimeLocked: !(secrets.asrConfigured && material),
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/clinic-admin/provider-secrets", async (request) => {
    const { context, principal } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.PROVIDER_SECRET_MANAGE,
    );
    const body = providerSecretBodySchema.parse(request.body);
    const evaluation = evaluateProviderSecretSubmission({
      kind: body.kind,
      secret: body.secret,
      processingRegion: body.processingRegion,
      ...(body.endpoint ? { endpoint: body.endpoint } : {}),
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new AppError(409, evaluation.reason, "转写密钥提交被拒绝。", false);
    }
    const wrappingKeyHex = requireConfigured(
      options.providerSecretWrappingKeyHex,
      "PROVIDER_SECRET_WRAPPING_KEY_UNCONFIGURED",
      "服务器封装密钥尚未配置，无法保管转写密钥。",
    );
    const custody = requireConfigured(
      options.providerSecretCustody,
      "PROVIDER_SECRET_CUSTODY_UNCONFIGURED",
      "转写密钥代管尚未配置。",
    );
    try {
      const stored = await custody.putSecret({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        kind: evaluation.kind,
        secret: body.secret,
        actorId: principal.id,
        correlationId: request.id,
        wrappingKeyHex,
      });
      return {
        data: {
          kind: stored.kind,
          configured: true,
          version: stored.version,
        },
        correlationId: request.id,
      };
    } catch (error) {
      throw mapSecretError(error);
    }
  });

  app.post("/v1/clinic-admin/scribe-consent-material", async (request) => {
    const { context, principal } = await resolveAuthorizedActor(
      request,
      options,
      authorizationActionIds.SCRIBE_CONSENT_MATERIAL_REGISTER,
    );
    const body = consentMaterialBodySchema.parse(request.body);
    const store = requireConfigured(
      options.scribeConsentMaterialStore,
      "SCRIBE_CONSENT_MATERIAL_UNCONFIGURED",
      "录音告知文本仓储尚未配置。",
    );
    const material = await store.register({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      version: body.version,
      displayText: body.displayText,
      actorId: principal.id,
      correlationId: request.id,
      at: (options.now ?? (() => new Date()))(),
    });
    return {
      data: {
        version: material.version,
        contentSha256: material.contentSha256,
        syntheticTestOnly: material.syntheticTestOnly,
      },
      correlationId: request.id,
    };
  });
}
