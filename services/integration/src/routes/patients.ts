import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  allergyIntoleranceSchema,
  vitalSignSchema,
} from "../domain/clinical-record.js";
import {
  idempotencyKeySchema,
  minimalPatientSchema,
  patientSearchSchema,
  requestContextSchema,
  startEncounterSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface PatientRouteOptions {
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function idempotencyKey(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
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
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前患者流程操作。",
      false,
    );
  }
}

function auditActor(principal: AuthenticatedPrincipal): {
  actorId: string;
  actorRole: string;
} {
  return {
    actorId: principal.id,
    actorRole:
      principal.roleAssignments.find((assignment) => assignment.active)?.role ??
      "UNKNOWN",
  };
}

/**
 * 仅三个临床记录端点要求专用审计存储；一般患者流程（搜索/建档/接诊）
 * 沿用既有基线，不因本切片扩大审计依赖面。
 */
function requireClinicalAudit(
  options: PatientRouteOptions,
): ClinicalRecordAuditRepository {
  return requireConfigured(
    options.clinicalRecordAuditRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床审计存储尚未配置，系统不会执行患者临床记录读写。",
  );
}

/**
 * 审计写入失败一律 fail-closed：写侧在 FHIR 写入前失败时不会触达平台；
 * FHIR 已成功后的审计失败返回可重试 503，同一 Idempotency-Key 可安全重放。
 */
async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
): Promise<void> {
  try {
    await audit.append(input);
  } catch (cause) {
    throw new AppError(
      503,
      "CLINICAL_AUDIT_WRITE_FAILED",
      "临床审计写入失败，操作未获审计确认，请使用相同幂等键重试。",
      true,
      { cause },
    );
  }
}

function resolveAuthorizedDependencies(
  request: FastifyRequest,
  options: PatientRouteOptions,
  action: AuthorizationAction,
) {
  const context = requestContext(request);
  const gateway = requireConfigured(
    options.clinicalGateway,
    "CLINICAL_PLATFORM_UNCONFIGURED",
    "临床数据平台尚未配置。",
  );
  const principalResolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "临床身份校验尚未配置，系统不会执行患者流程操作。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINICAL_AUTHORIZATION_UNCONFIGURED",
    "临床授权服务尚未配置，系统不会执行患者流程操作。",
  );
  return {
    context,
    gateway,
    principalResolver,
    authorizationService,
    action,
  };
}

export function registerPatientRoutes(
  app: FastifyInstance,
  options: PatientRouteOptions,
): void {
  app.get("/v1/patients/search", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.PATIENT_SEARCH,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const criteria = patientSearchSchema.parse(request.query);
    const candidates = await dependencies.gateway.searchPatientCandidates(
      dependencies.context,
      criteria,
    );

    return {
      data: {
        candidates,
        requiresHumanConfirmation: true as const,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/patients", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.PATIENT_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const input = minimalPatientSchema.parse(request.body);
    const patient = await dependencies.gateway.registerPatient(
      dependencies.context,
      input,
      idempotencyKey(request),
    );

    return {
      data: { patient },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const input = startEncounterSchema.parse(request.body);
    const encounter = await dependencies.gateway.startEncounter(
      dependencies.context,
      input.patientId,
      idempotencyKey(request),
    );

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });

  app.post("/v1/vital-signs", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.VITAL_SIGN_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const clinicalRecordAudit = requireClinicalAudit(options);
    const input = vitalSignSchema.parse(request.body);
    const key = idempotencyKey(request);
    const actor = auditActor(principal);
    await appendAuditOrThrow(clinicalRecordAudit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "VITAL_SIGN_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      idempotencyKey: key,
    });
    const record = await dependencies.gateway.recordVitalSign(
      dependencies.context,
      input,
      key,
    );
    await appendAuditOrThrow(clinicalRecordAudit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "VITAL_SIGN_CREATE",
      outcome: "SUCCEEDED",
      patientId: input.patientId,
      ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      resourceType: "Observation",
      resourceId: record.id,
      idempotencyKey: key,
    });

    return {
      data: { vitalSign: record },
      correlationId: request.id,
    };
  });

  app.get("/v1/patients/:patientId/allergies", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ALLERGY_READ,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const { patientId } = request.params as { patientId?: string };

    if (!patientId || patientId.trim().length === 0) {
      throw new AppError(
        400,
        "CLINICAL_RECORD_VALIDATION_FAILED",
        "缺少患者标识，无法读取过敏史。",
        false,
      );
    }
    const clinicalRecordAudit = requireClinicalAudit(options);
    const allergies = await dependencies.gateway.listPatientAllergies(
      dependencies.context,
      patientId,
    );
    await appendAuditOrThrow(clinicalRecordAudit, {
      ...dependencies.context,
      ...auditActor(principal),
      correlationId: request.id,
      action: "ALLERGY_READ",
      outcome: "SUCCEEDED",
      patientId,
    });

    return {
      data: { allergies },
      correlationId: request.id,
    };
  });

  app.post("/v1/allergies", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ALLERGY_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const clinicalRecordAudit = requireClinicalAudit(options);
    const input = allergyIntoleranceSchema.parse(request.body);
    const key = idempotencyKey(request);
    const actor = auditActor(principal);
    await appendAuditOrThrow(clinicalRecordAudit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      idempotencyKey: key,
    });
    const record = await dependencies.gateway.recordAllergy(
      dependencies.context,
      input,
      key,
    );
    await appendAuditOrThrow(clinicalRecordAudit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_CREATE",
      outcome: "SUCCEEDED",
      patientId: input.patientId,
      resourceType: "AllergyIntolerance",
      resourceId: record.id,
      idempotencyKey: key,
    });

    return {
      data: { allergy: record },
      correlationId: request.id,
    };
  });
}
