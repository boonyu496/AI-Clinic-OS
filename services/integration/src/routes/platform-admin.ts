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
import { ingestDiagnosisCodeWorkbook } from "../application/diagnosis-code-catalog-application.js";
import { publicDiagnosisCodeRelease } from "../domain/diagnosis-code-catalog.js";
import type { DiagnosisCodeCatalogRepository } from "../ports/diagnosis-code-catalog-repository.js";
import type { PlatformClinicRegistry } from "../ports/platform-clinic-registry.js";
import {
  PlatformClinicRegistryAuditWriteError,
  PlatformClinicRegistryConflictError,
} from "../ports/platform-clinic-registry.js";
import { authorizePlatformRequest } from "./authorization-guard.js";

export interface PlatformAdminRouteOptions {
  providerSecretCustody?: ProviderSecretCustody;
  providerSecretWrappingKeyHex?: string;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  platformClinicRegistry?: PlatformClinicRegistry;
  diagnosisCodeCatalogRepository?: DiagnosisCodeCatalogRepository;
  providerAllowedHosts?: readonly string[];
  providerTestEndpointsEnabled?: boolean;
}

const identifierSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/u);

const createTenantSchema = z
  .object({
    tenantId: identifierSchema,
    clinicId: identifierSchema,
    tenantDisplayName: z.string().trim().min(2).max(128),
    clinicDisplayName: z.string().trim().min(2).max(128),
    timezone: z.string().trim().min(3).max(64).default("Asia/Shanghai"),
  })
  .strict();

const platformClinicParamsSchema = z.object({
  tenantId: identifierSchema,
  clinicId: identifierSchema,
});
const capabilityParamsSchema = platformClinicParamsSchema.extend({
  kind: z.enum(["ASR_TRANSCRIPTION", "LLM_NOTE_DRAFT"]),
});

const importReleaseSchema = z
  .object({
    sourceFilename: z.string().trim().min(1).max(256),
    versionLabel: z.string().trim().min(1).max(64).optional(),
    workbookBase64: z.string().min(24).max(4_000_000),
  })
  .strict();

const releaseIdSchema = z.object({
  releaseId: z.string().uuid(),
});

const externalBindingsSchema = z
  .object({
    medplumOrganizationRef: z.string().trim().min(3).max(512),
    erpCompanyRef: z.string().trim().min(2).max(512),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

const verifyBindingsSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    verificationNote: z.string().trim().min(8).max(512),
  })
  .strict();

const transitionBodySchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().min(4).max(512),
  })
  .strict();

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
    targetTenantId: identifierSchema,
    assignClinicId: z.string().min(1).max(132),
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

function mapRegistryError(error: unknown): never {
  if (error instanceof PlatformClinicRegistryAuditWriteError) {
    throw new AppError(
      503,
      "AUDIT_WRITE_FAILED",
      "平台诊所生命周期审计写入失败，操作已回滚。",
      true,
    );
  }
  if (error instanceof PlatformClinicRegistryConflictError) {
    throw new AppError(409, error.code, "平台诊所操作被拒绝。", false);
  }
  throw error;
}

function requireRegistry(
  options: PlatformAdminRouteOptions,
): PlatformClinicRegistry {
  if (!options.platformClinicRegistry) {
    throw new AppError(
      503,
      "PLATFORM_CLINIC_REGISTRY_UNCONFIGURED",
      "平台诊所注册表尚未配置。",
      false,
    );
  }
  return options.platformClinicRegistry;
}

function idempotencyKey(request: {
  headers: Record<string, string | string[] | undefined>;
}): string {
  const raw = request.headers["idempotency-key"];
  return z
    .string()
    .min(8)
    .max(128)
    .parse(Array.isArray(raw) ? raw[0] : raw);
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

function legacyPlatformTenantFromPrincipal(
  principal: AuthenticatedPrincipal,
): string {
  const tenantIds = new Set(
    principal.roleAssignments
      .filter(
        (assignment) =>
          assignment.active && assignment.role === "PLATFORM_ADMIN",
      )
      .map((assignment) => assignment.tenantId),
  );
  if (tenantIds.size !== 1) {
    throw new AppError(
      409,
      "PLATFORM_TARGET_TENANT_REQUIRED",
      "请使用包含 tenantId 的平台管理接口。",
      false,
    );
  }
  return [...tenantIds][0]!;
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

function assertCapabilityTargetReady(
  target: Awaited<ReturnType<PlatformClinicRegistry["find"]>>,
): asserts target is NonNullable<typeof target> {
  if (!target) {
    throw new AppError(
      404,
      "PLATFORM_CLINIC_NOT_FOUND",
      "目标诊所不存在。",
      false,
    );
  }
  if (
    target.status !== "ACTIVE" ||
    target.binding.provenance !== "PLATFORM_VERIFIED"
  ) {
    throw new AppError(
      409,
      "PLATFORM_CLINIC_NOT_READY_FOR_CAPABILITY",
      "目标诊所尚未完成平台绑定核验和激活。",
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

  app.get("/v1/platform-admin/tenants", async (request) => {
    const { principal } = await authorizePlatformRequest(request, options, {
      action: authorizationActionIds.PLATFORM_CLINIC_DIRECTORY_READ,
      ...guard,
    });
    try {
      const clinics = await requireRegistry(options).list({
        actorId: principal.id,
        correlationId: request.id,
      });
      return { data: { clinics }, correlationId: request.id };
    } catch (error) {
      throw mapRegistryError(error);
    }
  });

  app.post("/v1/platform-admin/tenants", async (request) => {
    const { principal } = await authorizePlatformRequest(request, options, {
      action: authorizationActionIds.PLATFORM_TENANT_PROVISION,
      ...guard,
    });
    const body = createTenantSchema.parse(request.body);
    try {
      const result = await requireRegistry(
        options,
      ).createTenantWithPrimaryClinic({
        ...body,
        actorId: principal.id,
        correlationId: request.id,
        idempotencyKey: idempotencyKey(request),
      });
      return { data: result, correlationId: request.id };
    } catch (error) {
      throw mapRegistryError(error);
    }
  });

  app.post(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/bindings",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.PLATFORM_CLINIC_LIFECYCLE_MANAGE,
        ...guard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const body = externalBindingsSchema.parse(request.body);
      try {
        const clinic = await requireRegistry(options).bindExternalSystems({
          ...params,
          ...body,
          actorId: principal.id,
          correlationId: request.id,
        });
        return { data: { clinic }, correlationId: request.id };
      } catch (error) {
        throw mapRegistryError(error);
      }
    },
  );

  app.post(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/bindings/verify",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.PLATFORM_CLINIC_LIFECYCLE_MANAGE,
        ...guard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const body = verifyBindingsSchema.parse(request.body);
      try {
        const clinic = await requireRegistry(options).verifyExternalBindings({
          ...params,
          ...body,
          actorId: principal.id,
          correlationId: request.id,
        });
        return { data: { clinic }, correlationId: request.id };
      } catch (error) {
        throw mapRegistryError(error);
      }
    },
  );

  for (const transition of ["activate", "suspend", "restore"] as const) {
    app.post(
      `/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/${transition}`,
      async (request) => {
        const { principal } = await authorizePlatformRequest(request, options, {
          action: authorizationActionIds.PLATFORM_CLINIC_LIFECYCLE_MANAGE,
          ...guard,
        });
        const params = platformClinicParamsSchema.parse(request.params);
        const body = transitionBodySchema.parse(request.body);
        try {
          const clinic = await requireRegistry(options).transition({
            ...params,
            ...body,
            transition: transition.toUpperCase() as
              "ACTIVATE" | "SUSPEND" | "RESTORE",
            actorId: principal.id,
            correlationId: request.id,
          });
          return { data: { clinic }, correlationId: request.id };
        } catch (error) {
          throw mapRegistryError(error);
        }
      },
    );
  }

  app.post("/v1/platform-admin/provider-secrets", async (request) => {
    const { principal } = await authorizePlatformRequest(request, options, {
      action: authorizationActionIds.PROVIDER_SECRET_PLATFORM_MANAGE,
      ...guard,
    });
    const body = platformSecretBodySchema.parse(request.body);
    const evaluation = evaluatePlatformProviderSecret(
      {
        kind: body.kind,
        vendor: body.vendor,
        processingRegion: body.processingRegion,
        ...(body.endpoint ? { endpoint: body.endpoint } : {}),
        ...(body.appId ? { appId: body.appId } : {}),
        ...(body.apiKey ? { apiKey: body.apiKey } : {}),
        ...(body.apiSecret ? { apiSecret: body.apiSecret } : {}),
        ...(body.model ? { model: body.model } : {}),
      },
      {
        allowedCustomHosts: options.providerAllowedHosts ?? [],
        allowTestHosts: options.providerTestEndpointsEnabled ?? false,
      },
    );
    if (evaluation.outcome !== "ACCEPTABLE") {
      throw new AppError(409, evaluation.reason, "平台密钥提交被拒绝。", false);
    }
    const wrappingKeyHex = requireWrappingKey(options);
    const custody = requireCustody(options);
    const targetTenantId = body.targetTenantId;
    const assignClinicId = body.assignClinicId;
    if (options.platformClinicRegistry) {
      const target = await options.platformClinicRegistry.find({
        tenantId: targetTenantId,
        clinicId: assignClinicId,
      });
      assertCapabilityTargetReady(target);
    } else {
      assertAssignableClinic(principal, targetTenantId, assignClinicId);
    }
    try {
      const stored = await custody.putPlatformSecret({
        tenantId: targetTenantId,
        clinicId: assignClinicId,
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
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_CAPABILITY_ASSIGN,
        ...guard,
      });
      const params = clinicIdParamsSchema.parse(request.params);
      const tenantId = legacyPlatformTenantFromPrincipal(principal);
      assertAssignableClinic(principal, tenantId, params.clinicId);
      const body = assignBodySchema.parse(request.body);
      const custody = requireCustody(options);
      try {
        const assigned = await custody.assignClinicCapability({
          tenantId,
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

  app.post(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/capabilities",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_CAPABILITY_ASSIGN,
        ...guard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const target = await requireRegistry(options).find(params);
      assertCapabilityTargetReady(target);
      const body = assignBodySchema.parse(request.body);
      try {
        const assigned = await requireCustody(options).assignClinicCapability({
          tenantId: params.tenantId,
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

  app.get(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/capabilities",
    async (request) => {
      await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_CAPABILITY_ASSIGN,
        ...guard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const target = await requireRegistry(options).find(params);
      assertCapabilityTargetReady(target);
      const status = await requireCustody(options).getStatus(params);
      return { data: status, correlationId: request.id };
    },
  );

  for (const operation of ["disable", "restore"] as const) {
    app.post(
      `/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/capabilities/:kind/${operation}`,
      async (request) => {
        const { principal } = await authorizePlatformRequest(request, options, {
          action: authorizationActionIds.CLINIC_CAPABILITY_ASSIGN,
          ...guard,
        });
        const params = capabilityParamsSchema.parse(request.params);
        assertCapabilityTargetReady(
          await requireRegistry(options).find({
            tenantId: params.tenantId,
            clinicId: params.clinicId,
          }),
        );
        try {
          const status = await requireCustody(
            options,
          ).setClinicCapabilityEnabled({
            tenantId: params.tenantId,
            clinicId: params.clinicId,
            kind: params.kind,
            enabled: operation === "restore",
            actorId: principal.id,
            correlationId: request.id,
          });
          return { data: status, correlationId: request.id };
        } catch (error) {
          throw mapSecretError(error);
        }
      },
    );
  }

  app.get("/v1/platform-admin/clinics", async (request) => {
    const { principal } = await authorizePlatformRequest(request, options, {
      action: authorizationActionIds.PROVIDER_SECRET_PLATFORM_MANAGE,
      ...guard,
    });
    const custody = requireCustody(options);
    const tenantId = legacyPlatformTenantFromPrincipal(principal);
    try {
      const clinics = await custody.listPlatformClinics({
        tenantId,
        clinicIds: platformClinicsFromPrincipal(principal, tenantId),
        actorId: principal.id,
        correlationId: request.id,
      });
      return { data: { clinics }, correlationId: request.id };
    } catch (error) {
      throw mapSecretError(error);
    }
  });

  const catalogGuard = {
    ...guard,
    forbiddenCode: "DIAGNOSIS_CATALOG_PLATFORM_FORBIDDEN",
    forbiddenMessage: "无权维护诊断编码目录。",
  } as const;

  app.get("/v1/platform-admin/diagnosis-code-releases", async (request) => {
    await authorizePlatformRequest(request, options, {
      action: authorizationActionIds.DIAGNOSIS_CATALOG_PLATFORM_MANAGE,
      ...catalogGuard,
    });
    const releases = await requireDiagnosisCatalog(options).listReleases();
    return {
      data: { releases: releases.map(publicDiagnosisCodeRelease) },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/platform-admin/diagnosis-code-releases",
    { bodyLimit: 4 * 1024 * 1024 },
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.DIAGNOSIS_CATALOG_PLATFORM_MANAGE,
        ...catalogGuard,
      });
      const body = importReleaseSchema.parse(request.body);
      const workbook = Buffer.from(body.workbookBase64, "base64");
      const release = await ingestDiagnosisCodeWorkbook({
        repository: requireDiagnosisCatalog(options),
        workbook,
        sourceFilename: body.sourceFilename,
        actorId: principal.id,
        correlationId: request.id,
        ...(body.versionLabel ? { versionLabel: body.versionLabel } : {}),
      });
      return {
        data: { release: publicDiagnosisCodeRelease(release) },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/platform-admin/diagnosis-code-releases/:releaseId/activate",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.DIAGNOSIS_CATALOG_PLATFORM_MANAGE,
        ...catalogGuard,
      });
      const params = releaseIdSchema.parse(request.params);
      const release = await requireDiagnosisCatalog(options).activate({
        releaseId: params.releaseId,
        actorId: principal.id,
        at: new Date().toISOString(),
        correlationId: request.id,
      });
      return {
        data: { release: publicDiagnosisCodeRelease(release) },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/platform-admin/diagnosis-code-releases/:releaseId/revoke",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.DIAGNOSIS_CATALOG_PLATFORM_MANAGE,
        ...catalogGuard,
      });
      const params = releaseIdSchema.parse(request.params);
      const release = await requireDiagnosisCatalog(options).revoke({
        releaseId: params.releaseId,
        actorId: principal.id,
        at: new Date().toISOString(),
        correlationId: request.id,
      });
      return {
        data: { release: publicDiagnosisCodeRelease(release) },
        correlationId: request.id,
      };
    },
  );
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

function requireDiagnosisCatalog(
  options: PlatformAdminRouteOptions,
): DiagnosisCodeCatalogRepository {
  if (!options.diagnosisCodeCatalogRepository) {
    throw new AppError(
      503,
      "DIAGNOSIS_CODE_CATALOG_UNCONFIGURED",
      "诊断编码目录尚未配置。",
      false,
    );
  }
  return options.diagnosisCodeCatalogRepository;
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
