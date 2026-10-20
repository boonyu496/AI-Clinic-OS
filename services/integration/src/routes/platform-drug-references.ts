import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  clinicalInstructionFromPlatformReference,
  publishPlatformDrugReferenceByClinic,
} from "../domain/platform-drug-reference.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PlatformDrugReferenceStore } from "../ports/platform-drug-reference-store.js";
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
  const status =
    result.code.endsWith("NOT_FOUND")
      ? 404
      : result.code.includes("FORBIDDEN") ||
          result.code.includes("SCOPE_MISMATCH") ||
          result.code === "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC"
        ? 403
        : result.code.includes("CONFLICT")
          ? 409
          : result.code.includes("UNAVAILABLE") ||
              result.code.includes("UNCONFIGURED") ||
              result.code.includes("OUTCOME_UNKNOWN")
            ? 503
            : 400;
  throw new AppError(status, result.code, result.message, false);
}

function operationId(request: FastifyRequest): string {
  return z
    .string()
    .trim()
    .min(8)
    .max(128)
    .parse(firstHeader(request.headers["idempotency-key"]));
}

function trustedPhysicianReference(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): string {
  const qualification = principal.clinicalQualifications.find(
    (item) =>
      item.active &&
      item.type === "PHYSICIAN" &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId &&
      typeof item.practitionerReference === "string" &&
      item.practitionerReference.startsWith("PractitionerRole/"),
  );
  if (!qualification?.practitionerReference) {
    throw new AppError(
      403,
      "PLATFORM_REFERENCE_PHYSICIAN_REQUIRED",
      "缺少当前诊所有效医师资格或 PractitionerRole 绑定。",
      false,
    );
  }
  return qualification.practitionerReference;
}

export function registerPlatformDrugReferenceRoutes(
  app: FastifyInstance,
  options: {
    platformDrugReferenceStore?: PlatformDrugReferenceStore;
    principalResolver?: PrincipalResolver;
    authorizationService?: AuthorizationService;
    clinicalGateway?: ClinicalGateway;
    now?: () => Date;
  },
): void {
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
    return { context, principal };
  }

  function store(): PlatformDrugReferenceStore {
    return requireConfigured(
      options.platformDrugReferenceStore,
      "PLATFORM_REFERENCE_STORE_UNCONFIGURED",
      "平台药品参考持久化尚未配置。",
    );
  }

  app.get("/v1/platform-drug-references", async (request) => {
    await authorize(request, authorizationActionIds.KNOWLEDGE_RELEASE_READ);
    const nowIso = (options.now ?? (() => new Date()))().toISOString();
    const references = await store().list();
    return {
      data: {
        references: references.map((reference) => {
          const clinical = clinicalInstructionFromPlatformReference({
            reference,
            nowIso,
          });
          return {
            ...reference,
            clinicallyUsable: clinical.ok,
            /** 草稿/缺正文不投影临床可用说明书正文。 */
            clinicalInstructionText: clinical.ok
              ? clinical.instructionText
              : null,
          };
        }),
        sharedAcrossClinics: true,
        isPatientRecord: false,
      },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/platform-drug-references/:referenceId/calls",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      );
      const body = callBodySchema.parse(request.body);
      const practitionerReference = trustedPhysicianReference(
        principal,
        context,
      );
      if (body.practitionerId !== practitionerReference) {
        throw new AppError(
          403,
          "PLATFORM_REFERENCE_PRACTITIONER_MISMATCH",
          "请求中的医师标识必须与当前有效 PHYSICIAN.practitionerReference 一致。",
          false,
        );
      }
      const gateway = requireConfigured(
        options.clinicalGateway,
        "PLATFORM_REFERENCE_CLINICAL_UNCONFIGURED",
        "平台药品参考的就诊核验尚未配置。",
      );
      await gateway.getEncounter(context, body.encounterId);
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = await store().recordCall({
        operationId: operationId(request),
        referenceId,
        ...context,
        actorId: principal.id,
        practitionerId: body.practitionerId,
        practitionerReference,
        encounterId: body.encounterId,
        correlationId: request.id,
        readAt: (options.now ?? (() => new Date()))().toISOString(),
      });
      if (!result.ok) fail(result);
      const clinical = clinicalInstructionFromPlatformReference({
        reference: result.reference,
        nowIso: result.read.readAt,
      });
      return {
        data: {
          reference: result.reference,
          read: result.read,
          replayed: result.replayed,
          clinicallyUsable: result.clinicallyUsable,
          clinicalInstructionText: clinical.ok
            ? clinical.instructionText
            : null,
          isPatientRecord: false,
        },
        correlationId: request.id,
      };
    },
  );

  app.put(
    "/v1/platform-drug-references/:referenceId/clinic-regimen",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_CLINIC_FORMULA_AUTHOR,
      );
      const body = overlayBodySchema.parse(request.body);
      const practitionerReference = trustedPhysicianReference(
        principal,
        context,
      );
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = await store().saveOverlay({
        operationId: operationId(request),
        overlayId: `${context.tenantId}|${context.clinicId}|${referenceId}`,
        referenceId,
        ...context,
        actorId: principal.id,
        practitionerReference,
        ...body,
        correlationId: request.id,
      });
      if (!result.ok) fail(result);
      return {
        data: {
          overlay: result.overlay,
          referenceUnchanged: true,
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/platform-drug-references/:referenceId/clinic-regimen",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      );
      const practitionerReference = trustedPhysicianReference(
        principal,
        context,
      );
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const result = await store().readOverlay({
        referenceId,
        ...context,
        actorId: principal.id,
        practitionerReference,
        correlationId: request.id,
        operationId: operationId(request),
      });
      if (!result.ok) fail(result);
      return {
        data: { overlay: result.overlay, replayed: result.replayed },
        correlationId: request.id,
      };
    },
  );

  /** 显式拒绝诊所发布平台内容；不提供成功路径。 */
  app.post(
    "/v1/platform-drug-references/:referenceId/publish",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.KNOWLEDGE_RELEASE_READ,
      );
      trustedPhysicianReference(principal, context);
      const references = await store().list();
      const referenceId = (request.params as { referenceId: string })
        .referenceId;
      const reference = references.find(
        (item) => item.referenceId === referenceId,
      );
      if (!reference) {
        fail({
          ok: false,
          code: "PLATFORM_REFERENCE_NOT_FOUND",
          message: "平台药品参考不存在。",
        });
      }
      fail(publishPlatformDrugReferenceByClinic({ reference }));
    },
  );
}
