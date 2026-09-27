import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  minimalPatientSchema,
  patientConfirmationParamsSchema,
  patientSearchSchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface PatientRouteOptions {
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  patientConfirmationGate?: PatientConfirmationGate;
  patientConfirmationAuditRepository?: PatientConfirmationAuditRepository;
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

function auditActorRole(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
) {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  if (!assignment) {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前患者流程操作。",
      false,
    );
  }
  return assignment.role;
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

  return { context, gateway, principalResolver, authorizationService, action };
}

function resolveConfirmationDependencies(options: PatientRouteOptions) {
  return {
    patientConfirmationGate: requireConfigured(
      options.patientConfirmationGate?.withAuditTransaction
        ? options.patientConfirmationGate
        : undefined,
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",
      "患者确认门禁尚未配置，系统不会创建接诊。",
    ),
    patientConfirmationAuditRepository: requireConfigured(
      options.patientConfirmationAuditRepository,
      "PATIENT_CONFIRMATION_AUDIT_UNCONFIGURED",
      "患者确认审计尚未配置，系统不会创建接诊。",
    ),
  };
}

async function requireAuditWrite(
  operation: () => Promise<void>,
  code: string,
  message: string,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    throw new AppError(503, code, message, true, { cause: error });
  }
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

  app.post("/v1/patients/:patientId/confirm", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.PATIENT_CONFIRM_EXISTING,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const confirmationDependencies = resolveConfirmationDependencies(options);
    const { patientId } = patientConfirmationParamsSchema.parse(request.params);
    const confirmationKey = idempotencyKey(request);
    const confirmationId = randomUUID();

    await dependencies.gateway.getPatientCandidate(
      dependencies.context,
      patientId,
    );

    const confirmation = await confirmationDependencies.patientConfirmationGate
      .withAuditTransaction!(async (gate, audit) => {
      const receipt = await gate.issue({
        context: dependencies.context,
        patientId,
        actorId: principal.id,
        idempotencyKey: confirmationKey,
        confirmationId,
      });
      await requireAuditWrite(
        () =>
          audit.recordConfirmation({
            context: dependencies.context,
            patientId,
            actorId: principal.id,
            actorRole: auditActorRole(principal, dependencies.context),
            confirmationId: receipt.id,
            correlationId: request.id,
          }),
        "PATIENT_CONFIRMATION_AUDIT_FAILED",
        "患者确认审计暂时不可用，确认回执未生效。",
      );
      return receipt;
    }).catch((error: unknown) => {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "SQL_COMMIT_OUTCOME_UNKNOWN"
      ) {
        throw new AppError(
          503,
          "PATIENT_CONFIRMATION_OUTCOME_UNKNOWN",
          "原操作提交结果不明，请保留原操作键核对，勿使用新键重试。",
          false,
        );
      }
      throw error;
    });

    return {
      data: { confirmation },
      correlationId: request.id,
    };
  });

  app.post("/v1/patients/:patientId/confirm/reconcile", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.PATIENT_CONFIRM_EXISTING,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const { patientId } = patientConfirmationParamsSchema.parse(request.params);
    const key = idempotencyKey(request);
    const {
      patientConfirmationGate: gate,
      patientConfirmationAuditRepository: audit,
    } = resolveConfirmationDependencies(options);
    const lookup = requireConfigured(
      gate.readConfirmationRequest?.bind(gate),
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",
      "患者确认核对尚未配置。",
    );
    const reconcileAudit = requireConfigured(
      audit.recordConfirmationReconciliation?.bind(audit),
      "PATIENT_CONFIRMATION_AUDIT_UNCONFIGURED",
      "患者确认核对审计尚未配置。",
    );
    const confirmation = await lookup({
      context: dependencies.context,
      patientId,
      actorId: principal.id,
      idempotencyKey: key,
    });
    await requireAuditWrite(
      () =>
        reconcileAudit({
          context: dependencies.context,
          patientId,
          actorId: principal.id,
          actorRole: auditActorRole(principal, dependencies.context),
          correlationId: request.id,
          idempotencyKey: key,
          result: confirmation ? "FOUND" : "ABSENT",
          ...(confirmation ? { confirmationId: confirmation.id } : {}),
        }),
      "PATIENT_CONFIRMATION_AUDIT_FAILED",
      "患者确认核对审计失败，未返回核对结果。",
    );
    return {
      data: confirmation
        ? { status: "SUCCEEDED" as const, confirmation }
        : { status: "CONFIRMED_ABSENT" as const },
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
}
