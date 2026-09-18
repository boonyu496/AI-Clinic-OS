import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  clinicMedicalProfilePayloadHash,
  clinicMedicalProfileResourceHash,
  clinicMedicineTypes,
  publicClinicMedicalProfilePendingWrite,
  toClinicMedicalProfileView,
  unconfiguredClinicMedicalProfileView,
  type ClinicMedicalProfileOperationReceipt,
  type ClinicMedicalProfileRecord,
  type ClinicMedicineType,
} from "../domain/clinic-medical-profile.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
  ClinicMedicalProfileIdempotencyConflictError,
  ClinicMedicalProfileIntentUnavailableError,
  ClinicMedicalProfileOutcomeUnknownError,
  ClinicMedicalProfileWritePendingError,
} from "../ports/clinic-medical-profile-repository.js";
import type { PlatformClinicRegistry } from "../ports/platform-clinic-registry.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { authorizePlatformRequest } from "./authorization-guard.js";

export interface ClinicMedicalProfileRouteOptions {
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  platformClinicRegistry?: PlatformClinicRegistry;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const identifierSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/u);

const platformClinicParamsSchema = z.object({
  tenantId: identifierSchema,
  clinicId: identifierSchema,
});

const upsertBodySchema = z
  .object({
    medicineType: z.enum(clinicMedicineTypes),
    expectedVersion: z.number().int().min(0),
  })
  .strict();

const platformGuard = {
  identityUnconfiguredCode: "PLATFORM_ADMIN_IDENTITY_UNCONFIGURED",
  identityUnconfiguredMessage:
    "平台管理身份校验尚未配置，系统不会处理诊所医学类型。",
  authorizationUnconfiguredCode: "PLATFORM_ADMIN_AUTHORIZATION_UNCONFIGURED",
  authorizationUnconfiguredMessage:
    "平台管理授权服务尚未配置，系统不会处理诊所医学类型。",
  forbiddenCode: "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
  forbiddenMessage: "无权配置诊所医学类型。",
} as const;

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
      "CLINIC_MEDICAL_PROFILE_ACCESS_FORBIDDEN",
      "无权查看当前诊所的医学类型配置。",
      false,
    );
  }
}

function idempotencyKey(request: FastifyRequest): string {
  return z
    .string()
    .min(8)
    .max(128)
    .parse(firstHeader(request.headers["idempotency-key"]));
}

function mapWriteError(error: unknown): AppError {
  if (error instanceof ClinicMedicalProfileConflictError) {
    return new AppError(
      409,
      "CLINIC_MEDICAL_PROFILE_VERSION_CONFLICT",
      "诊所医学类型版本已变化，未覆盖写入。",
      false,
    );
  }
  if (error instanceof ClinicMedicalProfileClinicMissingError) {
    return new AppError(
      404,
      "PLATFORM_CLINIC_NOT_FOUND",
      "目标诊所不在平台目录中，未写入医学类型。",
      false,
    );
  }
  if (error instanceof ClinicMedicalProfileIdempotencyConflictError) {
    return new AppError(
      409,
      "CLINIC_MEDICAL_PROFILE_IDEMPOTENCY_CONFLICT",
      "同一幂等键不能改为另一种医学类型。",
      false,
    );
  }
  if (error instanceof ClinicMedicalProfileOutcomeUnknownError) {
    return new AppError(
      503,
      "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
      "诊所医学类型写入结果无法确认。不得把它记成审计失败或配置未落库。请用原幂等键核对回执，确认前不要改类型或换新键。",
      true,
    );
  }
  if (error instanceof ClinicMedicalProfileWritePendingError) {
    const originalKey = error.intent?.idempotencyKey;
    return new AppError(
      409,
      "CLINIC_MEDICAL_PROFILE_WRITE_PENDING",
      originalKey
        ? `该诊所有未决医学类型写入（原操作键 ${originalKey}）。确认前不能换新键或其他管理员写入。`
        : "该诊所有未决医学类型写入。确认前不能换新键或其他管理员写入。",
      true,
    );
  }
  if (error instanceof ClinicMedicalProfileIntentUnavailableError) {
    return new AppError(
      503,
      "CLINIC_MEDICAL_PROFILE_INTENT_UNAVAILABLE",
      "无法预登记诊所医学类型写入意图，未尝试保存配置。",
      true,
    );
  }
  if (error instanceof ClinicMedicalProfileAuditWriteError) {
    return new AppError(
      503,
      "CLINIC_MEDICAL_PROFILE_AUDIT_FAILED",
      "诊所医学类型审计暂时不可用，未保存配置。",
      true,
    );
  }
  if (error instanceof AppError) {
    return error;
  }
  return new AppError(
    503,
    "CLINIC_MEDICAL_PROFILE_AUDIT_FAILED",
    "诊所医学类型审计暂时不可用，未保存配置。",
    true,
  );
}

function viewFromReceipt(
  receipt: ClinicMedicalProfileOperationReceipt,
): ReturnType<typeof toClinicMedicalProfileView> {
  return toClinicMedicalProfileView({
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    medicineType: receipt.medicineType,
    version: receipt.version,
    lastIdempotencyKey: receipt.idempotencyKey,
    lastCorrelationId: receipt.correlationId,
    createdAt: receipt.createdAt,
    updatedAt: receipt.createdAt,
    updatedBy: receipt.actorId,
  });
}

async function readView(
  repository: ClinicMedicalProfileRepository | undefined,
  scope: { tenantId: string; clinicId: string },
) {
  if (!repository) {
    return unconfiguredClinicMedicalProfileView;
  }
  return toClinicMedicalProfileView(await repository.find(scope));
}

function nextRecord(input: {
  existing: ClinicMedicalProfileRecord | null;
  scope: { tenantId: string; clinicId: string };
  medicineType: ClinicMedicineType;
  actorId: string;
  correlationId: string;
  idempotencyKey: string;
  now: string;
}): ClinicMedicalProfileRecord {
  return {
    tenantId: input.scope.tenantId,
    clinicId: input.scope.clinicId,
    medicineType: input.medicineType,
    version: (input.existing?.version ?? 0) + 1,
    lastIdempotencyKey: input.idempotencyKey,
    lastCorrelationId: input.correlationId,
    createdAt: input.existing?.createdAt ?? input.now,
    updatedAt: input.now,
    updatedBy: input.actorId,
  };
}

export function registerClinicMedicalProfileRoutes(
  app: FastifyInstance,
  options: ClinicMedicalProfileRouteOptions,
): void {
  app.get("/v1/clinic/medical-profile", async (request) => {
    const context = requestContext(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINIC_MEDICAL_PROFILE_IDENTITY_UNCONFIGURED",
      "诊所医学类型身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINIC_MEDICAL_PROFILE_AUTHORIZATION_UNCONFIGURED",
      "诊所医学类型授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINIC_MEDICAL_PROFILE_READ,
      context,
    );
    return {
      data: {
        profile: await readView(
          options.clinicMedicalProfileRepository,
          context,
        ),
      },
      correlationId: request.id,
    };
  });

  app.get(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile",
    async (request) => {
      await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_MEDICAL_PROFILE_MANAGE,
        ...platformGuard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const pendingWrite = options.clinicMedicalProfileRepository
        ? publicClinicMedicalProfilePendingWrite(
            await options.clinicMedicalProfileRepository.findPendingWrite(
              params,
            ),
          )
        : null;
      return {
        data: {
          profile: await readView(
            options.clinicMedicalProfileRepository,
            params,
          ),
          pendingWrite,
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile/operations/:idempotencyKey",
    async (request) => {
      await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_MEDICAL_PROFILE_MANAGE,
        ...platformGuard,
      });
      const params = platformClinicParamsSchema
        .extend({
          idempotencyKey: z.string().min(8).max(128),
        })
        .parse(request.params);
      const repository = requireConfigured(
        options.clinicMedicalProfileRepository,
        "CLINIC_MEDICAL_PROFILE_STORE_UNCONFIGURED",
        "诊所医学类型仓储尚未配置。",
      );
      const receipt = await repository.findReceipt({
        scope: { tenantId: params.tenantId, clinicId: params.clinicId },
        idempotencyKey: params.idempotencyKey,
      });
      if (!receipt) {
        throw new AppError(
          404,
          "CLINIC_MEDICAL_PROFILE_OPERATION_NOT_FOUND",
          "未找到该幂等键的诊所医学类型操作回执。",
          false,
        );
      }
      return {
        data: {
          receipt: {
            idempotencyKey: receipt.idempotencyKey,
            payloadHash: receipt.payloadHash,
            status: receipt.status,
            medicineType: receipt.medicineType,
            version: receipt.version,
            createdAt: receipt.createdAt,
          },
          profile:
            receipt.status === "SUCCEEDED" ? viewFromReceipt(receipt) : null,
          currentProfile: await readView(repository, params),
          historical: receipt.status === "SUCCEEDED",
        },
        correlationId: request.id,
      };
    },
  );

  app.put(
    "/v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile",
    async (request) => {
      const { principal } = await authorizePlatformRequest(request, options, {
        action: authorizationActionIds.CLINIC_MEDICAL_PROFILE_MANAGE,
        ...platformGuard,
      });
      const params = platformClinicParamsSchema.parse(request.params);
      const body = upsertBodySchema.parse(request.body);
      const key = idempotencyKey(request);
      const repository = requireConfigured(
        options.clinicMedicalProfileRepository,
        "CLINIC_MEDICAL_PROFILE_STORE_UNCONFIGURED",
        "诊所医学类型仓储尚未配置。",
      );
      const registry = requireConfigured(
        options.platformClinicRegistry,
        "PLATFORM_CLINIC_REGISTRY_UNCONFIGURED",
        "平台诊所目录尚未配置，不能写入医学类型。",
      );
      const payloadHash = clinicMedicalProfilePayloadHash(body.medicineType);
      const pendingWrite = await repository.findPendingWrite(params);
      if (
        pendingWrite &&
        (pendingWrite.actorId !== principal.id ||
          pendingWrite.idempotencyKey !== key)
      ) {
        throw mapWriteError(
          new ClinicMedicalProfileWritePendingError(
            "clinic medical profile has an unresolved write",
            pendingWrite,
          ),
        );
      }
      if (pendingWrite && pendingWrite.payloadHash !== payloadHash) {
        throw new AppError(
          409,
          "CLINIC_MEDICAL_PROFILE_IDEMPOTENCY_CONFLICT",
          "同一幂等键不能改为另一种医学类型。",
          false,
        );
      }
      const existingReceipt = await repository.findReceipt({
        scope: params,
        actorId: principal.id,
        idempotencyKey: key,
      });
      if (existingReceipt) {
        if (existingReceipt.payloadHash !== payloadHash) {
          throw new AppError(
            409,
            "CLINIC_MEDICAL_PROFILE_IDEMPOTENCY_CONFLICT",
            "同一幂等键不能改为另一种医学类型。",
            false,
          );
        }
        if (existingReceipt.status === "OUTCOME_UNKNOWN") {
          throw new AppError(
            503,
            "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
            "诊所医学类型写入结果无法确认。不得把它记成审计失败或配置未落库。请用原幂等键核对回执，确认前不要改类型或换新键。",
            true,
          );
        }
        return {
          data: {
            profile: viewFromReceipt(existingReceipt),
            currentProfile: await readView(repository, params),
            replayed: true,
            historical: true,
          },
          correlationId: request.id,
        };
      }
      if (pendingWrite) {
        throw new AppError(
          503,
          "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN",
          "诊所医学类型写入结果无法确认。不得把它记成审计失败或配置未落库。请用原幂等键核对回执，确认前不要改类型或换新键。",
          true,
        );
      }
      const existing = await repository.find(params);
      const clinic = await registry.find(params);
      const now = new Date().toISOString();
      const record = nextRecord({
        existing,
        scope: params,
        medicineType: body.medicineType,
        actorId: principal.id,
        correlationId: request.id,
        idempotencyKey: key,
        now,
      });
      try {
        const saved = await repository.saveWithAudit({
          record,
          previousVersion: existing?.version ?? null,
          expectedVersion: body.expectedVersion,
          clinicExists: Boolean(clinic),
          payloadHash,
          audit: {
            tenantId: params.tenantId,
            clinicId: params.clinicId,
            actorId: principal.id,
            actorRole: "PLATFORM_ADMIN",
            eventType: "CLINIC_MEDICAL_PROFILE_UPDATED",
            medicineType: body.medicineType,
            version: record.version,
            correlationId: request.id,
            resourceHash: clinicMedicalProfileResourceHash(record),
          },
        });
        return {
          data: {
            profile: toClinicMedicalProfileView(saved),
            currentProfile: toClinicMedicalProfileView(saved),
            replayed: false,
            historical: false,
          },
          correlationId: request.id,
        };
      } catch (error) {
        throw mapWriteError(error);
      }
    },
  );
}
