import type { FastifyInstance, FastifyRequest } from "fastify";
import { AppointmentApplicationService } from "../application/appointment-application-service.js";
import {
  appointmentArrivalInputSchema,
  appointmentBookingInputSchema,
  appointmentCancellationInputSchema,
  appointmentListQuerySchema,
} from "../domain/appointment.js";
import {
  authorizationActionCatalog,
  authorizationActionIds,
} from "../domain/authorization-actions.js";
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
import type { AppointmentAuditRepository } from "../ports/appointment-audit-repository.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface AppointmentRouteOptions {
  enabled: boolean;
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService: AuthorizationService;
  patientConfirmationGate?: PatientConfirmationGate;
  patientConfirmationAuditRepository?: PatientConfirmationAuditRepository;
  appointmentAuditRepository?: AppointmentAuditRepository;
  now?: () => Date;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function context(request: FastifyRequest): ResourceScope {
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

function appointmentId(request: FastifyRequest): string {
  const value = (request.params as { appointmentId?: unknown }).appointmentId;
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw new AppError(400, "VALIDATION_ERROR", "预约标识不正确。", false);
  }
  return value;
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

function actorRole(
  principal: AuthenticatedPrincipal,
  scope: ResourceScope,
  action: AuthorizationAction,
) {
  const allowedRoles = authorizationActionCatalog[action].allowedRoles;
  const role = principal.roleAssignments.find(
    (assignment) =>
      assignment.active &&
      assignment.tenantId === scope.tenantId &&
      assignment.clinicId === scope.clinicId &&
      allowedRoles.includes(assignment.role),
  )?.role;
  if (!role) {
    throw new AppError(
      403,
      "APPOINTMENT_ACCESS_FORBIDDEN",
      "无权访问当前诊所的预约。",
      false,
    );
  }
  return role;
}

async function authorize(
  request: FastifyRequest,
  options: AppointmentRouteOptions,
  action: AuthorizationAction,
) {
  if (!options.enabled) {
    throw new AppError(
      503,
      "APPOINTMENT_MODULE_DISABLED",
      "当前诊所未启用预约模块；仍可使用直接接诊。",
      false,
    );
  }
  const resourceScope = context(request);
  const resolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "员工身份校验尚未配置。",
  );
  const principal = await resolver.resolve(request);
  const decision = options.authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "APPOINTMENT_ACCESS_FORBIDDEN",
      "无权访问当前诊所的预约。",
      false,
    );
  }
  return {
    context: resourceScope,
    actorId: principal.id,
    actorRole: actorRole(principal, resourceScope, action),
    correlationId: request.id,
  };
}

function service(options: AppointmentRouteOptions) {
  return new AppointmentApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "APPOINTMENT_GATEWAY_UNCONFIGURED",
      "预约临床平台能力尚未配置。",
    ),
    patientConfirmationGate: requireConfigured(
      options.patientConfirmationGate,
      "APPOINTMENT_CONFIRMATION_GATE_UNCONFIGURED",
      "预约患者确认门禁尚未配置。",
    ),
    patientConfirmationAuditRepository: requireConfigured(
      options.patientConfirmationAuditRepository,
      "APPOINTMENT_CONFIRMATION_GATE_UNCONFIGURED",
      "预约患者确认审计尚未配置。",
    ),
    appointmentAuditRepository: requireConfigured(
      options.appointmentAuditRepository,
      "APPOINTMENT_AUDIT_UNCONFIGURED",
      "预约审计尚未配置。",
    ),
    ...(options.now ? { now: options.now } : {}),
  });
}

export function registerAppointmentRoutes(
  app: FastifyInstance,
  options: AppointmentRouteOptions,
): void {
  app.get("/v1/appointments", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.APPOINTMENT_READ,
    );
    const query = appointmentListQuerySchema.parse(request.query);
    const appointments = await service(options).list(actor, query);
    return { data: { appointments }, correlationId: request.id };
  });

  app.post("/v1/appointments", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.APPOINTMENT_CREATE,
    );
    const appointment = await service(options).create(
      actor,
      appointmentBookingInputSchema.parse(request.body),
      idempotencyKey(request),
    );
    return { data: { appointment }, correlationId: request.id };
  });

  app.post("/v1/appointments/:appointmentId/arrive", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.APPOINTMENT_ARRIVE,
    );
    const input = appointmentArrivalInputSchema.parse(request.body);
    const appointment = await service(options).transition(
      actor,
      appointmentId(request),
      { targetStatus: "arrived", expectedVersion: input.expectedVersion },
      idempotencyKey(request),
    );
    return { data: { appointment }, correlationId: request.id };
  });

  app.post("/v1/appointments/:appointmentId/cancel", async (request) => {
    const actor = await authorize(
      request,
      options,
      authorizationActionIds.APPOINTMENT_CANCEL,
    );
    const input = appointmentCancellationInputSchema.parse(request.body);
    const appointment = await service(options).transition(
      actor,
      appointmentId(request),
      {
        targetStatus: "cancelled",
        expectedVersion: input.expectedVersion,
        cancellationCode: input.cancellationCode,
      },
      idempotencyKey(request),
    );
    return { data: { appointment }, correlationId: request.id };
  });
}
