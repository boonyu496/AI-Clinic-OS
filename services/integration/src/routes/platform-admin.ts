import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import {
  evaluatePlatformProviderSecret,
  serializeProviderCredentialPayload,
} from "../domain/scribe-runtime-policy.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { ProviderSecretCustody } from "../ports/provider-secret-custody.js";
import {
  ProviderSecretAuditWriteError,
  ProviderSecretConflictError,
} from "../ports/provider-secret-custody.js";
import { authorizeProtectedRequest } from "./authorization-guard.js";

export interface PlatformAdminRouteOptions {
  providerSecretCustody?: ProviderSecretCustody;
  providerSecretWrappingKeyHex?: string;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const platformSecretBodySchema = z
  .object({
    kind: z.enum(["ASR_TRANSCRIPTION", "LLM_NOTE_DRAFT"]),
    vendor: z.enum(["IFLYTEK", "DEEPSEEK", "OPENAI_COMPATIBLE"]),
    processingRegion: z.literal("CN"),
    endpoint: z.string().url().max(2048).optional(),
    appId: z.string().min(8).max(256).optional(),
    apiKey: z.string().min(8).max(256).optional(),
    apiSecret: z.string().min(8).max(256).optional(),
    model: z.string().min(1).max(128).optional(),
    assignClinicId: z.string().min(1).max(132).optional(),
  })
  .strict();

const assignBodySchema = z
  .object({
    kind: z.enum(["ASR_TRANSCRIPTION", "LLM_NOTE_DRAFT"]),
  })
  .strict();

const clinicIdParamsSchema = z
  .object({
    clinicId: z.string().min(1).max(132),
  })
  .strict();

function mapSecretError(error: unknown): never {
  if (error instanceof ProviderSecretAuditWriteError) {
    throw new AppError(
      503,
      "AUDIT_WRITE_FAILED",
      "平台密钥审计写入失败，操作已回滚。",
      true,
    );
  }
  if (error instanceof ProviderSecretConflictError) {
    throw new AppError(409, error.message, "平台密钥提交被拒绝。", false);
  }
  throw error;
}

function platformClinicsFromPrincipal(
  principal: AuthenticatedPrincipal,
  tenantId: string,
): string[] {
  const ids = new Set<string>();
  for (const assignment of principal.roleAssignments) {
    if (
      assignment.active &&
      assignment.role === "PLATFORM_ADMIN" &&
      assignment.tenantId === tenantId
    ) {
      ids.add(assignment.clinicId);
    }
  }
  return [...ids];
}

function assertAssignableClinic(
  principal: AuthenticatedPrincipal,
  tenantId: string,
  clinicId: string,
): void {
  const allowed = platformClinicsFromPrincipal(principal, tenantId);
  if (!allowed.includes(clinicId)) {
    throw new AppError(
      403,
      "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
      "无权给该诊所分配平台能力。",
      false,
    );
  }
}

export function registerPlatformAdminRoutes(
  app: FastifyInstance,
  options: PlatformAdminRouteOptions,
): void {
  const guard = {
    identityUnconfiguredCode: "PLATFORM_ADMIN_IDENTITY_UNCONFIGURED",
    identityUnconfiguredMessage:
      "平台管理身份校验尚未配置，系统不会处理供应商密钥。",
    authorizationUnconfiguredCode: "PLATFORM_ADMIN_AUTHORIZATION_UNCONFIGURED",
    authorizationUnconfiguredMessage:
      "平台管理授权服务尚未配置，系统不会处理供应商密钥。",
    forbiddenCode: "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
    forbiddenMessage: "无权执行平台管理员密钥操作。",
  } as const;

  app.post("/v1/platform-admin/provider-secrets", async (request) => {
    const { principal, scope } = await authorizeProtectedRequest(
      request,
      options,
      {
        action: authorizationActionIds.PROVIDER_SECRET_PLATFORM_MANAGE,
        ...guard,
      },
    );
    const body = platformSecretBodySchema.parse(request.body);
    const evaluation = evaluatePlatformProviderSecret({
      kind: body.kind,
      vendor: body.vendor,
      processingRegion: body.processingRegion,
      ...(body.endpoint ? { endpoint: body.endpoint } : {}),
      ...(body.appId ? { appId: body.appId } : {}),
      ...(body.apiKey ? { apiKey: body.apiKey } : {}),
      ...(body.apiSecret ? { apiSecret: body.apiSecret } : {}),
      ...(body.model ? { model: body.model } : {}),
    });
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new AppError(409, evaluation.reason, "平台密钥提交被拒绝。", false);
    }
    const wrappingKeyHex = requireWrappingKey(options);
    const custody = requireCustody(options);
    const assignClinicId = body.assignClinicId ?? scope.clinicId;
    assertAssignableClinic(principal, scope.tenantId, assignClinicId);
    try {
      const stored = await custody.putPlatformSecret({
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        kind: evaluation.kind,
        vendor: evaluation.vendor,
        displayName: evaluation.displayName,
        payload: serializeProviderCredentialPayload(evaluation.payload),
        actorId: principal.id,
        correlationId: request.id,
        wrappingKeyHex,
        assignClinicId,
      });
      return {
        data: {
          kind: stored.kind,
          vendor: evaluation.vendor,
          configured: true,
          version: stored.version,
          assigned: stored.assigned,
          displayName: evaluation.displayName,
        },
        correlationId: request.id,
      };
    } catch (error) {
      throw mapSecretError(error);
    }
  });

  app.post(
    "/v1/platform-admin/clinics/:clinicId/capabilities",
    async (request) => {
      const { principal, scope } = await authorizeProtectedRequest(
        request,
        options,
        {
          action: authorizationActionIds.CLINIC_CAPABILITY_ASSIGN,
          ...guard,
        },
      );
      const params = clinicIdParamsSchema.parse(request.params);
      assertAssignableClinic(principal, scope.tenantId, params.clinicId);
      const body = assignBodySchema.parse(request.body);
      const custody = requireCustody(options);
      try {
        const assigned = await custody.assignClinicCapability({
          tenantId: scope.tenantId,
          clinicId: params.clinicId,
          kind: body.kind,
          actorId: principal.id,
          correlationId: request.id,
        });
        return { data: assigned, correlationId: request.id };
      } catch (error) {
        throw mapSecretError(error);
      }
    },
  );

  app.get("/v1/platform-admin/clinics", async (request) => {
    const { principal, scope } = await authorizeProtectedRequest(
      request,
      options,
      {
        action: authorizationActionIds.PROVIDER_SECRET_PLATFORM_MANAGE,
        ...guard,
      },
    );
    const custody = requireCustody(options);
    try {
      const clinics = await custody.listPlatformClinics({
        tenantId: scope.tenantId,
        clinicIds: platformClinicsFromPrincipal(principal, scope.tenantId),
        actorId: principal.id,
        correlationId: request.id,
      });
      return { data: { clinics }, correlationId: request.id };
    } catch (error) {
      throw mapSecretError(error);
    }
  });
}

function requireWrappingKey(options: PlatformAdminRouteOptions): string {
  if (!options.providerSecretWrappingKeyHex) {
    throw new AppError(
      503,
      "PROVIDER_SECRET_WRAPPING_KEY_UNCONFIGURED",
      "服务器封装密钥尚未配置，无法保管供应商密钥。",
      false,
    );
  }
  return options.providerSecretWrappingKeyHex;
}

function requireCustody(
  options: PlatformAdminRouteOptions,
): ProviderSecretCustody {
  if (!options.providerSecretCustody) {
    throw new AppError(
      503,
      "PROVIDER_SECRET_CUSTODY_UNCONFIGURED",
      "供应商密钥代管尚未配置。",
      false,
    );
  }
  return options.providerSecretCustody;
}
