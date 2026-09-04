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
  startEncounterSchema,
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
): string {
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
      options.patientConfirmationGate,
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

    await dependencies.gateway.getPatientCandidate(
      dependencies.context,
      patientId,
    );
    const confirmation =
      await confirmationDependencies.patientConfirmationGate.issue({
        context: dependencies.context,
        patientId,
        actorId: principal.id,
        idempotencyKey: confirmationKey,
        confirmationId: randomUUID(),
      });
    await confirmationDependencies.patientConfirmationAuditRepository.recordConfirmation(
      {
        context: dependencies.context,
        patientId,
        actorId: principal.id,
        actorRole: auditActorRole(principal, dependencies.context),
        confirmationId: confirmation.id,
        correlationId: request.id,
      },
    );

    return {
      data: { confirmation },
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
    const confirmationDependencies = resolveConfirmationDependencies(options);
    const input = startEncounterSchema.parse(request.body);
    const encounterIdempotencyKey = idempotencyKey(request);

    await confirmationDependencies.patientConfirmationGate.bindToEncounter({
      context: dependencies.context,
      patientId: input.patientId,
      actorId: principal.id,
      confirmationId: input.confirmationId,
      encounterIdempotencyKey,
    });
    await confirmationDependencies.patientConfirmationAuditRepository.recordEncounterBinding(
      {
        context: dependencies.context,
        patientId: input.patientId,
        actorId: principal.id,
        actorRole: auditActorRole(principal, dependencies.context),
        confirmationId: input.confirmationId,
        correlationId: request.id,
        encounterIdempotencyKey,
      },
    );
    const encounter = await dependencies.gateway.startEncounter(
      dependencies.context,
      input.patientId,
      encounterIdempotencyKey,
    );

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });
}
