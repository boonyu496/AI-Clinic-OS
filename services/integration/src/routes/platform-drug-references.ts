import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { InMemoryPlatformDrugReferenceStore } from "../adapters/construction/in-memory-platform-drug-reference-store.js";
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

const callBodySchema = z
  .object({
    practitionerId: z.string().trim().min(1),
    encounterId: z.string().trim().min(1),
  })
  .strict();

const overlayBodySchema = z
  .object({
    indication: z.string().trim().min(1),
    dose: z.string().trim().min(1),
    route: z.string().trim().min(1),
  })
  .strict();

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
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
    throw new AppError(403, "PLATFORM_REFERENCE_FORBIDDEN", "无权调用平台药品参考。", false);
  }
}

function fail(result: { ok: false; code: string; message: string }): never {
  const status = result.code.endsWith("NOT_FOUND") ? 404 : 400;
  throw new AppError(status, result.code, result.message, false);
}

export function registerPlatformDrugReferenceRoutes(
  app: FastifyInstance,
  options: {
    platformDrugReferenceStore?: InMemoryPlatformDrugReferenceStore;
    principalResolver?: PrincipalResolver;
    authorizationService?: AuthorizationService;
    now?: () => Date;
  },
): void {
  const store =
    options.platformDrugReferenceStore ??
    new InMemoryPlatformDrugReferenceStore();

  async function authorize(
    request: FastifyRequest,
    action: AuthorizationAction,
  ) {
    const context = requestContext(request);
    const principal = await requireConfigured(
      options.principalResolver,
      "PLATFORM_REFERENCE_IDENTITY_UNCONFIGURED",
      "平台药品参考的身份校验尚未配置。",
    ).resolve(request);
    requireAllowed(
      requireConfigured(
        options.authorizationService,
        "PLATFORM_REFERENCE_AUTHORIZATION_UNCONFIGURED",
        "平台药品参考的授权服务尚未配置。",
      ),
      principal,
      action,
      context,
    );
    return context;
  }

  app.get("/v1/platform-drug-references", async (request) => {
    await authorize(request, authorizationActionIds.KNOWLEDGE_RELEASE_READ);
    return {
      data: {
        references: store.list(),
        sharedAcrossClinics: true,
        isPatientRecord: false,
      },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/platform-drug-references/:referenceId/calls",
    async (request) => {
      const context = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      );
      const body = callBodySchema.parse(request.body);
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = store.call({
        referenceId,
        ...context,
        ...body,
        readAt: (options.now ?? (() => new Date()))().toISOString(),
      });
      if (!result.ok) fail(result);
      return {
        data: {
          reference: result.reference,
          read: result.read,
          isPatientRecord: false,
        },
        correlationId: request.id,
      };
    },
  );

  app.put(
    "/v1/platform-drug-references/:referenceId/clinic-regimen",
    async (request) => {
      const context = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_CLINIC_FORMULA_AUTHOR,
      );
      const body = overlayBodySchema.parse(request.body);
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = store.saveOverlay({
        overlayId: `${context.tenantId}|${context.clinicId}|${referenceId}`,
        referenceId,
        ...context,
        ...body,
      });
      if (!result.ok) fail(result);
      return {
        data: { overlay: result.overlay, referenceUnchanged: true },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/platform-drug-references/:referenceId/clinic-regimen",
    async (request) => {
      const context = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      );
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = store.readOverlay({ referenceId, ...context });
      if (!result.ok) fail(result);
      return { data: { overlay: result.overlay }, correlationId: request.id };
    },
  );
}
