import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  barcodeScanCreateSchema,
  clinicOpsDeviceCopy,
  ClinicOpsDeviceRuleError,
  deviceMapUpsertSchema,
  printAttemptCreateSchema,
} from "../domain/clinic-ops-devices.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type {
  ClinicOpsAuditAction,
  ClinicOpsAuditRepository,
} from "../ports/clinic-ops-audit-repository.js";
import type {
  ClinicOpsDeviceProvider,
  ClinicOpsOperationContext,
} from "../ports/clinic-ops-device-provider.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface ClinicOpsDeviceRouteOptions {
  clinicOpsDeviceProvider?: ClinicOpsDeviceProvider;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicOpsAuditRepository?: ClinicOpsAuditRepository;
}

const jobIdSchema = z.string().uuid();
const printJobQuerySchema = z.object({
  outcome: z.enum(["ATTEMPTED", "SUCCEEDED", "FAILED"]).optional(),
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
  if (!value) {
    throw new AppError(503, code, message, false);
  }
  return value;
}

function actorRoleOf(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): string {
  return (
    principal.roleAssignments.find(
      (item) =>
        item.active &&
        item.tenantId === context.tenantId &&
        item.clinicId === context.clinicId,
    )?.role ?? "UNKNOWN"
  );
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
      "CLINIC_OPS_ACCESS_FORBIDDEN",
      actorRoleOf(principal, resourceScope) === "UNKNOWN"
        ? clinicOpsDeviceCopy.aiCannotUse
        : clinicOpsDeviceCopy.accessForbidden,
      false,
    );
  }
}

function mapOpsError(error: unknown): never {
  if (error instanceof ClinicOpsDeviceRuleError) {
    throw new AppError(
      error.statusOverride ?? error.httpStatus,
      error.code,
      error.message,
      false,
    );
  }
  throw error;
}

function writeContext(
  request: FastifyRequest,
  context: ResourceScope,
  requireIdempotency: boolean,
): ClinicOpsOperationContext {
  const idempotency = firstHeader(request.headers["idempotency-key"]);
  return {
    ...context,
    correlationId: request.id,
    sourceOperationId: `clinic-ops:${request.id}`,
    ...(requireIdempotency || idempotency
      ? { idempotencyKey: idempotencyKeySchema.parse(idempotency) }
      : {}),
  };
}

async function appendAuditOrThrow(
  audit: ClinicOpsAuditRepository,
  input: Parameters<ClinicOpsAuditRepository["append"]>[0],
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "CLINIC_OPS_AUDIT_FAILED",
      clinicOpsDeviceCopy.auditFailed,
      true,
    );
  }
}

async function resolveAuthorized(
  request: FastifyRequest,
  options: ClinicOpsDeviceRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  provider: ClinicOpsDeviceProvider;
  principal: AuthenticatedPrincipal;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "DEVICE_MAP_IDENTITY_UNCONFIGURED",
    "诊所设备身份校验尚未配置。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "DEVICE_MAP_AUTHORIZATION_UNCONFIGURED",
    "诊所设备授权服务尚未配置。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const provider = requireConfigured(
    options.clinicOpsDeviceProvider,
    "DEVICE_MAP_UNCONFIGURED",
    clinicOpsDeviceCopy.unconfigured,
  );
  return { context, provider, principal };
}

function requireAudit(
  options: ClinicOpsDeviceRouteOptions,
): ClinicOpsAuditRepository {
  return requireConfigured(
    options.clinicOpsAuditRepository,
    "CLINIC_OPS_AUDIT_UNCONFIGURED",
    "诊所设备审计尚未配置。",
  );
}

async function withAudited<T>(
  options: ClinicOpsDeviceRouteOptions,
  request: FastifyRequest,
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
  action: ClinicOpsAuditAction,
  extras: { jobId?: string; scanId?: string },
  work: () => Promise<T>,
): Promise<T> {
  const audit = requireAudit(options);
  const base = {
    tenantId: context.tenantId,
    clinicId: context.clinicId,
    actorId: principal.id,
    actorRole: actorRoleOf(principal, context),
    correlationId: request.id,
    action,
    ...extras,
    operationId: `clinic-ops:${action}:${request.id}`,
  };
  await appendAuditOrThrow(audit, { ...base, outcome: "ATTEMPTED" });
  try {
    const result = await work();
    await appendAuditOrThrow(audit, { ...base, outcome: "SUCCEEDED" });
    return result;
  } catch (error) {
    const failureCode =
      error instanceof ClinicOpsDeviceRuleError
        ? error.code
        : error instanceof AppError
          ? error.code
          : "INTERNAL_ERROR";
    try {
      await audit.append({ ...base, outcome: "FAILED", failureCode });
    } catch {
      /* keep original error */
    }
    mapOpsError(error);
  }
}

export function registerClinicOpsDeviceRoutes(
  app: FastifyInstance,
  options: ClinicOpsDeviceRouteOptions,
): void {
  app.get("/v1/ops/device-map", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.DEVICE_MAP_READ,
    );
    const deviceMap = await withAudited(
      options,
      request,
      principal,
      context,
      "DEVICE_MAP_READ",
      {},
      () => provider.getDeviceMap(context),
    );
    return { data: { deviceMap }, correlationId: request.id };
  });

  app.put("/v1/ops/device-map", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.DEVICE_MAP_WRITE,
    );
    const input = deviceMapUpsertSchema.parse(request.body);
    const deviceMap = await withAudited(
      options,
      request,
      principal,
      context,
      "DEVICE_MAP_WRITE",
      {},
      () =>
        provider.upsertDeviceMap(writeContext(request, context, true), input),
    );
    return { data: { deviceMap }, correlationId: request.id };
  });

  app.get("/v1/ops/print-jobs", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PRINT_RETRY,
    );
    const query = printJobQuerySchema.parse(request.query);
    const printJobs = await withAudited(
      options,
      request,
      principal,
      context,
      "PRINT_RETRY",
      {},
      () =>
        provider.listPrintJobs(context, {
          ...(query.outcome ? { outcome: query.outcome } : {}),
        }),
    );
    return { data: { printJobs }, correlationId: request.id };
  });

  app.post("/v1/ops/print-jobs", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PRINT_RETRY,
    );
    const input = printAttemptCreateSchema.parse(request.body);
    const printJob = await withAudited(
      options,
      request,
      principal,
      context,
      "PRINT_RETRY",
      {},
      () =>
        provider.recordPrintAttempt(
          writeContext(request, context, true),
          input,
        ),
    );
    return { data: { printJob }, correlationId: request.id };
  });

  app.post("/v1/ops/print-jobs/:jobId/retry", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PRINT_RETRY,
    );
    const jobId = jobIdSchema.parse(
      (request.params as { jobId?: unknown }).jobId,
    );
    const printJob = await withAudited(
      options,
      request,
      principal,
      context,
      "PRINT_RETRY",
      { jobId },
      () => provider.retryPrint(writeContext(request, context, true), jobId),
    );
    return { data: { printJob }, correlationId: request.id };
  });

  app.post("/v1/ops/barcode-scans", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BARCODE_SCAN,
    );
    const input = barcodeScanCreateSchema.parse(request.body);
    const scan = await withAudited(
      options,
      request,
      principal,
      context,
      "BARCODE_SCAN",
      {},
      () => provider.scanBarcode(writeContext(request, context, false), input),
    );
    return { data: { scan }, correlationId: request.id };
  });
}
