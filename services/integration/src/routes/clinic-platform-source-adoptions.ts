import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  clinicInstructionOriginMappingDecisions,
  validateInstructionOriginMappingDecisionInput,
} from "../domain/clinic-instruction-origin-mapping.js";
import {
  clinicProductInstructionClinicalScopeDecisions,
  validateClinicalScopeDecisionInput,
} from "../domain/clinic-product-instruction-clinical-scope.js";
import {
  clinicPlatformSourceAdoptionCatalogKinds,
  clinicPlatformSourceAdoptionDecisions,
  clinicPlatformSourceAdoptionStatuses,
  validateAdoptionDecisionInput,
} from "../domain/clinic-platform-source-adoption.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicInstructionOriginMappingStore } from "../ports/clinic-instruction-origin-mapping-store.js";
import type { ClinicProductInstructionClinicalScopeStore } from "../ports/clinic-product-instruction-clinical-scope-store.js";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const decideBodySchema = z
  .object({
    catalogKind: z.string().trim().min(1).max(64),
    sourceId: z.string().trim().min(1).max(128),
    versionId: z.string().trim().min(1).max(128),
    contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
    decision: z.enum(clinicPlatformSourceAdoptionDecisions),
    expectedStatus: z.enum(clinicPlatformSourceAdoptionStatuses),
    expectedRevision: z.number().int().nonnegative(),
    applicability: z.string().trim().min(1).max(500),
    decisionNote: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

const mappingDecideBodySchema = z
  .object({
    knowledgeReleaseId: z.string().trim().uuid(),
    instructionId: z.string().trim().uuid(),
    decision: z.enum(clinicInstructionOriginMappingDecisions),
    expectedRevision: z.number().int().nonnegative(),
    sourceId: z.string().trim().min(1).max(128).optional(),
    versionId: z.string().trim().min(1).max(128).optional(),
    contentSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

const clinicalScopeDecideBodySchema = z
  .object({
    knowledgeReleaseId: z.string().trim().uuid(),
    instructionId: z.string().trim().uuid(),
    decision: z.enum(clinicProductInstructionClinicalScopeDecisions),
    expectedRevision: z.number().int().nonnegative(),
    expectedMappingRevision: z.number().int().positive().optional(),
    expectedInstructionStructuredContentSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    expectedReviewedBy: z.string().trim().min(1).max(256).optional(),
    expectedReviewedAt: z.string().trim().min(1).max(64).optional(),
    indicationIcd10Codes: z.array(z.string().trim().min(1).max(32)).optional(),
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
    throw new AppError(
      403,
      "PLATFORM_SOURCE_ADOPTION_FORBIDDEN",
      "无权访问诊所平台来源纳入。",
      false,
    );
  }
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
      "PLATFORM_SOURCE_ADOPTION_PHYSICIAN_REQUIRED",
      "缺少当前诊所有效医师资格或 PractitionerRole 绑定。",
      false,
    );
  }
  return qualification.practitionerReference;
}

function operationId(request: FastifyRequest): string {
  return z
    .string()
    .trim()
    .min(8)
    .max(128)
    .parse(firstHeader(request.headers["idempotency-key"]));
}

function fail(result: { ok: false; code: string; message: string }): never {
  const status = result.code.includes("FORBIDDEN")
    ? 403
    : result.code.includes("CAS_CONFLICT") ||
        result.code.includes("OPERATION_CONFLICT") ||
        result.code.includes("TRANSITION_CONFLICT")
      ? 409
      : result.code.includes("UNAVAILABLE") ||
          result.code.includes("UNCONFIGURED") ||
          result.code.includes("OUTCOME_UNKNOWN") ||
          result.code === "PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE"
        ? 503
        : 400;
  throw new AppError(status, result.code, result.message, false);
}

function mappingStore(
  adoptionStore: ClinicPlatformSourceAdoptionStore,
): ClinicInstructionOriginMappingStore {
  return requireConfigured(
    adoptionStore.instructionOriginMappings,
    "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
    "说明书来源映射持久化尚未配置。",
  );
}

function clinicalScopeStore(
  adoptionStore: ClinicPlatformSourceAdoptionStore,
): ClinicProductInstructionClinicalScopeStore {
  return requireConfigured(
    adoptionStore.clinicalScopes,
    "CLINICAL_SCOPE_STORE_UNCONFIGURED",
    "说明书临床适用范围持久化尚未配置。",
  );
}

export function registerClinicPlatformSourceAdoptionRoutes(
  app: FastifyInstance,
  options: {
    clinicPlatformSourceAdoptionStore?: ClinicPlatformSourceAdoptionStore;
    principalResolver?: PrincipalResolver;
    authorizationService?: AuthorizationService;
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
      "PLATFORM_SOURCE_ADOPTION_IDENTITY_UNCONFIGURED",
      "诊所平台来源纳入的身份校验尚未配置。",
    ).resolve(request);
    requireAllowed(
      requireConfigured(
        options.authorizationService,
        "PLATFORM_SOURCE_ADOPTION_AUTHORIZATION_UNCONFIGURED",
        "诊所平台来源纳入的授权服务尚未配置。",
      ),
      principal,
      action,
      context,
    );
    return { context, principal };
  }

  function store(): ClinicPlatformSourceAdoptionStore {
    return requireConfigured(
      options.clinicPlatformSourceAdoptionStore,
      "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
      "诊所平台来源纳入持久化尚未配置。",
    );
  }

  app.get(
    "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.PLATFORM_SOURCE_ADOPTION_READ,
      );
      trustedPhysicianReference(principal, context);
      const query = z
        .object({
          knowledgeReleaseId: z.string().trim().uuid(),
          instructionId: z.string().trim().uuid(),
        })
        .strict()
        .parse(request.query ?? {});
      const result = await mappingStore(store()).getMapping({
        ...context,
        actorId: principal.id,
        correlationId: request.id,
        knowledgeReleaseId: query.knowledgeReleaseId,
        instructionId: query.instructionId,
        now: (options.now ?? (() => new Date()))(),
      });
      if (!result.ok) fail(result);
      return {
        data: {
          mapping: result.mapping,
          clinicalSuggestionsEnabled: false as const,
          isPatientRecord: false as const,
          notice:
            "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.PLATFORM_SOURCE_ADOPTION_DECIDE,
      );
      const practitionerReference = trustedPhysicianReference(
        principal,
        context,
      );
      const body = mappingDecideBodySchema.parse(request.body);
      const validated = validateInstructionOriginMappingDecisionInput({
        knowledgeReleaseId: body.knowledgeReleaseId,
        instructionId: body.instructionId,
        decision: body.decision,
        expectedRevision: body.expectedRevision,
        ...(body.sourceId !== undefined ? { sourceId: body.sourceId } : {}),
        ...(body.versionId !== undefined ? { versionId: body.versionId } : {}),
        ...(body.contentSha256 !== undefined
          ? { contentSha256: body.contentSha256 }
          : {}),
      });
      if (!validated.ok) fail(validated);

      const result = await mappingStore(store()).decide({
        operationId: operationId(request),
        ...context,
        actorId: principal.id,
        practitionerReference,
        correlationId: request.id,
        knowledgeReleaseId: validated.knowledgeReleaseId,
        instructionId: validated.instructionId,
        decision: validated.decision,
        expectedRevision: validated.expectedRevision,
        sourceId: validated.sourceId,
        versionId: validated.versionId,
        contentSha256: validated.contentSha256,
        now: (options.now ?? (() => new Date()))(),
      });
      if (!result.ok) fail(result);

      return {
        data: {
          ok: true as const,
          replayed: result.replayed,
          decisionReceipt: result.decisionReceipt,
          currentMapping: result.currentMapping,
          clinicalSuggestionsEnabled: false as const,
          isPatientRecord: false as const,
          notice:
            "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.PLATFORM_SOURCE_ADOPTION_READ,
      );
      const query = z
        .object({
          knowledgeReleaseId: z.string().trim().uuid(),
          instructionId: z.string().trim().uuid(),
        })
        .strict()
        .parse(request.query ?? {});
      const result = await clinicalScopeStore(store()).getScope({
        ...context,
        actorId: principal.id,
        correlationId: request.id,
        knowledgeReleaseId: query.knowledgeReleaseId,
        instructionId: query.instructionId,
        now: (options.now ?? (() => new Date()))(),
      });
      if (!result.ok) fail(result);
      return {
        data: {
          scope: result.scope,
          authoritySnapshot: result.authoritySnapshot,
          clinicalSuggestionsEnabled: false as const,
          isPatientRecord: false as const,
          notice:
            "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.PLATFORM_SOURCE_ADOPTION_DECIDE,
      );
      const practitionerReference = trustedPhysicianReference(
        principal,
        context,
      );
      const body = clinicalScopeDecideBodySchema.parse(request.body);
      const validated = validateClinicalScopeDecisionInput({
        knowledgeReleaseId: body.knowledgeReleaseId,
        instructionId: body.instructionId,
        decision: body.decision,
        expectedRevision: body.expectedRevision,
        ...(body.expectedMappingRevision !== undefined
          ? { expectedMappingRevision: body.expectedMappingRevision }
          : {}),
        ...(body.expectedInstructionStructuredContentSha256 !== undefined
          ? {
              expectedInstructionStructuredContentSha256:
                body.expectedInstructionStructuredContentSha256,
            }
          : {}),
        ...(body.expectedReviewedBy !== undefined
          ? { expectedReviewedBy: body.expectedReviewedBy }
          : {}),
        ...(body.expectedReviewedAt !== undefined
          ? { expectedReviewedAt: body.expectedReviewedAt }
          : {}),
        ...(body.indicationIcd10Codes !== undefined
          ? { indicationIcd10Codes: body.indicationIcd10Codes }
          : {}),
      });
      if (!validated.ok) fail(validated);

      const result = await clinicalScopeStore(store()).decide({
        operationId: operationId(request),
        ...context,
        actorId: principal.id,
        practitionerReference,
        correlationId: request.id,
        knowledgeReleaseId: validated.knowledgeReleaseId,
        instructionId: validated.instructionId,
        decision: validated.decision,
        expectedRevision: validated.expectedRevision,
        expectedMappingRevision: validated.expectedMappingRevision,
        expectedInstructionStructuredContentSha256:
          validated.expectedInstructionStructuredContentSha256,
        expectedReviewedBy: validated.expectedReviewedBy,
        expectedReviewedAt: validated.expectedReviewedAt,
        indicationIcd10Codes: validated.indicationIcd10Codes,
        now: (options.now ?? (() => new Date()))(),
      });
      if (!result.ok) fail(result);

      return {
        data: {
          ok: true as const,
          replayed: result.replayed,
          decisionReceipt: result.decisionReceipt,
          currentScope: result.currentScope,
          clinicalSuggestionsEnabled: false as const,
          isPatientRecord: false as const,
          notice:
            "说明书临床适用范围决策不是签署、开方或启用候选推荐；clinicalSuggestionsEnabled 恒为 false。",
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/clinic/platform-source-adoptions/product-instruction-versions",
    async (request) => {
      const { context, principal } = await authorize(
        request,
        authorizationActionIds.PLATFORM_SOURCE_ADOPTION_READ,
      );
      trustedPhysicianReference(principal, context);
      const query = z
        .object({
          referenceId: z.string().trim().min(1).max(128).optional(),
        })
        .strict()
        .parse(request.query ?? {});
      const result = await store().listProductInstructionVersions({
        ...context,
        actorId: principal.id,
        correlationId: request.id,
        ...(query.referenceId ? { referenceId: query.referenceId } : {}),
        now: (options.now ?? (() => new Date()))(),
      });
      if (!result.ok) fail(result);
      return {
        data: {
          versions: result.versions,
          clinicalSuggestionsEnabled: false as const,
          isPatientRecord: false as const,
        },
        correlationId: request.id,
      };
    },
  );

  app.get("/v1/clinic/platform-source-adoptions", async (request) => {
    const { context, principal } = await authorize(
      request,
      authorizationActionIds.PLATFORM_SOURCE_ADOPTION_READ,
    );
    trustedPhysicianReference(principal, context);
    const query = z
      .object({
        catalogKind: z
          .enum(clinicPlatformSourceAdoptionCatalogKinds)
          .optional(),
      })
      .strict()
      .parse(request.query ?? {});
    const result = await store().listAdoptions({
      ...context,
      actorId: principal.id,
      correlationId: request.id,
      ...(query.catalogKind ? { catalogKind: query.catalogKind } : {}),
      now: (options.now ?? (() => new Date()))(),
    });
    if (!result.ok) fail(result);
    return {
      data: {
        adoptions: result.adoptions,
        clinicalSuggestionsEnabled: false as const,
        isPatientRecord: false as const,
        notice:
          "纳入状态不是签署、开方或启用候选推荐；患者当次确认仍须单独完成。",
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/clinic/platform-source-adoptions", async (request) => {
    const { context, principal } = await authorize(
      request,
      authorizationActionIds.PLATFORM_SOURCE_ADOPTION_DECIDE,
    );
    const practitionerReference = trustedPhysicianReference(principal, context);
    const body = decideBodySchema.parse(request.body);
    const validated = validateAdoptionDecisionInput({
      ...body,
      decisionNote: body.decisionNote ?? null,
    });
    if (!validated.ok) fail(validated);

    const result = await store().decide({
      operationId: operationId(request),
      ...context,
      actorId: principal.id,
      practitionerReference,
      correlationId: request.id,
      catalogKind: validated.catalogKind,
      sourceId: validated.sourceId,
      versionId: validated.versionId,
      contentSha256: validated.contentSha256,
      decision: validated.decision,
      expectedStatus: validated.expectedStatus,
      expectedRevision: validated.expectedRevision,
      applicability: validated.applicability,
      decisionNote: validated.decisionNote,
      now: (options.now ?? (() => new Date()))(),
    });
    if (!result.ok) fail(result);

    return {
      data: {
        ok: true as const,
        replayed: result.replayed,
        decisionReceipt: result.decisionReceipt,
        currentDecision: result.currentDecision,
        clinicalSuggestionsEnabled: false as const,
        isPatientRecord: false as const,
        notice:
          "纳入决策不是签署、开方或启用候选推荐；本切片 clinicalSuggestionsEnabled 恒为 false。",
      },
      correlationId: request.id,
    };
  });
}
