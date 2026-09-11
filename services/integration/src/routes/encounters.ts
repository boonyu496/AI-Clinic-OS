import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
  startEncounterSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterAccessAuditRepository } from "../ports/encounter-access-audit-repository.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";
import { tryProjectWaitingIntake } from "../application/today-task-projection.js";

export interface EncounterRouteOptions {
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  patientConfirmationGate?: PatientConfirmationGate;
  patientConfirmationAuditRepository?: PatientConfirmationAuditRepository;
  encounterAccessAuditRepository?: EncounterAccessAuditRepository;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
  now?: () => Date;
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

function encounterId(request: FastifyRequest): string {
  const value = (request.params as { encounterId?: unknown }).encounterId;
  if (typeof value !== "string" || !/^[A-Za-z0-9.-]{1,64}$/.test(value)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Encounter 标识不正确。",
      false,
    );
  }

  return value;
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
      "无权执行当前接诊流程操作。",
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
      "无权执行当前接诊流程操作。",
      false,
    );
  }
  return assignment.role;
}

function resolveAuthorizedDependencies(
  request: FastifyRequest,
  options: EncounterRouteOptions,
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
    "临床身份校验尚未配置，系统不会执行接诊流程操作。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINICAL_AUTHORIZATION_UNCONFIGURED",
    "临床授权服务尚未配置，系统不会执行接诊流程操作。",
  );

  return { context, gateway, principalResolver, authorizationService, action };
}

function resolveConfirmationDependencies(options: EncounterRouteOptions) {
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

async function requireAuditWrite(
  operation: () => Promise<void>,
  code: string,
  message: string,
): Promise<void> {
  try {
    await operation();
  } catch {
    throw new AppError(503, code, message, true);
  }
}

export function registerEncounterRoutes(
  app: FastifyInstance,
  options: EncounterRouteOptions,
): void {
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
    await requireAuditWrite(
      () =>
        confirmationDependencies.patientConfirmationAuditRepository.recordEncounterBinding(
          {
            context: dependencies.context,
            patientId: input.patientId,
            actorId: principal.id,
            actorRole: auditActorRole(principal, dependencies.context),
            confirmationId: input.confirmationId,
            correlationId: request.id,
            encounterIdempotencyKey,
          },
        ),
      "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
      "患者确认绑定审计暂时不可用，未创建接诊。",
    );
    const encounter = await dependencies.gateway.startEncounter(
      dependencies.context,
      input.patientId,
      encounterIdempotencyKey,
    );
    try {
      await confirmationDependencies.patientConfirmationGate.attachBoundEncounter(
        {
          context: dependencies.context,
          patientId: input.patientId,
          actorId: principal.id,
          confirmationId: input.confirmationId,
          encounterId: encounter.id,
        },
      );
    } catch {
      request.log.warn(
        {
          correlationId: request.id,
          errorCode: "PATIENT_CONFIRMATION_ENCOUNTER_ATTACH_FAILED",
        },
        "Patient confirmation encounter attach skipped after Encounter create",
      );
    }
    if (options.todayTaskProjectionRepository) {
      const projection = await tryProjectWaitingIntake({
        repository: options.todayTaskProjectionRepository,
        context: dependencies.context,
        encounter,
        ...(options.now ? { now: options.now() } : {}),
      });
      if (projection === "skipped") {
        request.log.warn(
          {
            correlationId: request.id,
            errorCode: "TODAY_BOARD_PROJECTION_FAILED",
          },
          "Today board projection skipped after Encounter create",
        );
      }
    }

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });

  app.get("/v1/encounters/:encounterId", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_READ,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const auditRepository = requireConfigured(
      options.encounterAccessAuditRepository,
      "ENCOUNTER_AUDIT_UNCONFIGURED",
      "接诊读取审计尚未配置，系统不会返回接诊信息。",
    );
    const id = encounterId(request);
    const encounter = await dependencies.gateway.getEncounter(
      dependencies.context,
      id,
    );

    await requireAuditWrite(
      () =>
        auditRepository.recordEncounterSummaryRead({
          tenantId: dependencies.context.tenantId,
          clinicId: dependencies.context.clinicId,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          actorId: principal.id,
          actorRole: auditActorRole(principal, dependencies.context),
          correlationId: request.id,
        }),
      "ENCOUNTER_ACCESS_AUDIT_FAILED",
      "接诊读取审计暂时不可用，未返回接诊摘要。",
    );

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });
}
