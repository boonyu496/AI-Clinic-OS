import { createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  AuthorizationDecision,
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
  /** 托管审计密钥：operationId 用 HMAC-SHA-256 派生，原始幂等键不落库。 */
  clinicalAuditOperationKey?: string;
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
): Extract<AuthorizationDecision, { outcome: "ALLOW" }> {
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

  return decision;
}

function auditActor(
  principal: AuthenticatedPrincipal,
  authorization: Extract<AuthorizationDecision, { outcome: "ALLOW" }>,
): {
  actorId: string;
  actorRole: string;
} {
  return {
    actorId: principal.id,
    // 角色归因来自本次服务端授权决策中实际使用的角色，与授权结论同源。
    actorRole: authorization.authorizedRole,
  };
}

/**
 * 仅三个临床记录端点要求专用审计存储；一般患者流程（搜索/建档/接诊）
 * 沿用既有基线，不因本切片扩大审计依赖面。
 */
function requireClinicalAudit(options: PatientRouteOptions): {
  audit: ClinicalRecordAuditRepository;
  operationKey: string;
} {
  const audit = requireConfigured(
    options.clinicalRecordAuditRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床审计存储尚未配置，系统不会执行患者临床记录读写。",
  );
  const operationKey = requireConfigured(
    options.clinicalAuditOperationKey,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床审计操作密钥尚未配置，系统不会执行患者临床记录读写。",
  );
  return { audit, operationKey };
}

/**
 * operationId = HMAC-SHA-256(托管密钥, action:tenant:clinic:patient:唯一部分)。
 * 同一幂等业务操作的重试共享同一 operationId，支撑审计终态去重与对账；
 * correlationId 表示单次 HTTP 调用，两者不可互相替代。读取侧以
 * correlationId 作为唯一部分（每次读取是独立的披露事件）。
 */
function auditOperationId(
  operationKey: string,
  parts: {
    action: string;
    context: { tenantId: string; clinicId: string };
    patientId: string;
    uniquePart: string;
  },
): string {
  return createHmac("sha256", operationKey)
    .update(
      [
        parts.action,
        parts.context.tenantId,
        parts.context.clinicId,
        parts.patientId,
        parts.uniquePart,
      ].join(":"),
    )
    .digest("hex");
}

/**
 * 网关失败分类：可重试错误（超时/暂时不可用）意味着结果未知，
 * 不得断言为 FAILED；确定性业务拒绝记录为 FAILED。
 */
function terminalOutcomeFor(error: unknown): {
  outcome: "FAILED" | "OUTCOME_UNKNOWN";
  failureCode: string;
} {
  if (error instanceof AppError) {
    return {
      outcome: error.retryable ? "OUTCOME_UNKNOWN" : "FAILED",
      failureCode: error.code,
    };
  }
  return {
    outcome: "OUTCOME_UNKNOWN",
    failureCode: "CLINICAL_PLATFORM_OUTCOME_UNKNOWN",
  };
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
    const authorization = requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const input = vitalSignSchema.parse(request.body);
    const key = idempotencyKey(request);
    const actor = auditActor(principal, authorization);
    const operationId = auditOperationId(operationKey, {
      action: "VITAL_SIGN_CREATE",
      context: dependencies.context,
      patientId: input.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(audit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "VITAL_SIGN_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      idempotencyKey: key,
      operationId,
    });
    let record;
    try {
      record = await dependencies.gateway.recordVitalSign(
        dependencies.context,
        input,
        key,
      );
    } catch (error) {
      const terminal = terminalOutcomeFor(error);
      await appendAuditOrThrow(audit, {
        ...dependencies.context,
        ...actor,
        correlationId: request.id,
        action: "VITAL_SIGN_CREATE",
        outcome: terminal.outcome,
        failureCode: terminal.failureCode,
        patientId: input.patientId,
        ...(input.encounterId ? { encounterId: input.encounterId } : {}),
        idempotencyKey: key,
        operationId,
      });
      throw error;
    }
    await appendAuditOrThrow(audit, {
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
      operationId,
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
    const authorization = requireAllowed(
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
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, authorization);
    const operationId = auditOperationId(operationKey, {
      action: "ALLERGY_READ",
      context: dependencies.context,
      patientId,
      uniquePart: request.id,
    });
    await appendAuditOrThrow(audit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_READ",
      outcome: "ATTEMPTED",
      patientId,
      operationId,
    });
    let allergies;
    try {
      allergies = await dependencies.gateway.listPatientAllergies(
        dependencies.context,
        patientId,
      );
    } catch (error) {
      const terminal = terminalOutcomeFor(error);
      await appendAuditOrThrow(audit, {
        ...dependencies.context,
        ...actor,
        correlationId: request.id,
        action: "ALLERGY_READ",
        outcome: terminal.outcome,
        failureCode: terminal.failureCode,
        patientId,
        operationId,
      });
      throw error;
    }
    await appendAuditOrThrow(audit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_READ",
      outcome: "SUCCEEDED",
      patientId,
      operationId,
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
    const authorization = requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const input = allergyIntoleranceSchema.parse(request.body);
    const key = idempotencyKey(request);
    const actor = auditActor(principal, authorization);
    const operationId = auditOperationId(operationKey, {
      action: "ALLERGY_CREATE",
      context: dependencies.context,
      patientId: input.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(audit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      idempotencyKey: key,
      operationId,
    });
    let record;
    try {
      record = await dependencies.gateway.recordAllergy(
        dependencies.context,
        input,
        key,
      );
    } catch (error) {
      const terminal = terminalOutcomeFor(error);
      await appendAuditOrThrow(audit, {
        ...dependencies.context,
        ...actor,
        correlationId: request.id,
        action: "ALLERGY_CREATE",
        outcome: terminal.outcome,
        failureCode: terminal.failureCode,
        patientId: input.patientId,
        idempotencyKey: key,
        operationId,
      });
      throw error;
    }
    await appendAuditOrThrow(audit, {
      ...dependencies.context,
      ...actor,
      correlationId: request.id,
      action: "ALLERGY_CREATE",
      outcome: "SUCCEEDED",
      patientId: input.patientId,
      resourceType: "AllergyIntolerance",
      resourceId: record.id,
      idempotencyKey: key,
      operationId,
    });

    return {
      data: { allergy: record },
      correlationId: request.id,
    };
  });
}
