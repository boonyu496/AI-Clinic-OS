import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ClinicalScribeApplicationService } from "../application/clinical-scribe-application-service.js";
import {
  recordingConsentAttestationSchema,
  recordingSessionIdSchema,
  recordingTransitionInputSchema,
  type ClinicalScribeSession,
} from "../domain/clinical-scribe.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  patientIdSchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import type { ClinicalScribeConsentMaterialProvider } from "../ports/clinical-scribe-consent-material.js";
import type {
  ClinicalScribeDoctorActor,
  ClinicalScribeRepository,
} from "../ports/clinical-scribe-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const encounterParamsSchema = z.object({ encounterId: patientIdSchema });
const sessionParamsSchema = z.object({
  encounterId: patientIdSchema,
  sessionId: recordingSessionIdSchema,
});
const startBodySchema = z.object({
  consent: recordingConsentAttestationSchema,
});

export interface ClinicalScribeRouteOptions {
  clinicalGateway?: ClinicalGateway;
  clinicalScribeRepository?: ClinicalScribeRepository;
  clinicalScribeConsentMaterialProvider?: ClinicalScribeConsentMaterialProvider;
  clinicalScribeAudioStorage?: ClinicalScribeAudioStorage;
  principalResolver?: PrincipalResolver;
  authorizationService: AuthorizationService;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function contextFrom(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function idempotencyKeyFrom(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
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
  if (
    authorizationService.authorize({ principal, action, resourceScope })
      .outcome !== "ALLOW"
  ) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "无权读取或控制当前问诊录音。",
      false,
    );
  }
}

function actorFrom(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): ClinicalScribeDoctorActor {
  const doctor = principal.roleAssignments.some(
    (assignment) =>
      assignment.active &&
      assignment.role === "DOCTOR" &&
      assignment.tenantId === context.tenantId &&
      assignment.clinicId === context.clinicId,
  );
  const physician = principal.clinicalQualifications.some(
    (qualification) =>
      qualification.active &&
      qualification.type === "PHYSICIAN" &&
      qualification.tenantId === context.tenantId &&
      qualification.clinicId === context.clinicId,
  );
  if (!doctor || !physician) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "缺少当前诊所有效医生角色或执业资格。",
      false,
    );
  }
  return { id: principal.id, role: "DOCTOR" };
}

function serviceFrom(options: ClinicalScribeRouteOptions) {
  return new ClinicalScribeApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    ),
    ...(options.clinicalScribeRepository
      ? { repository: options.clinicalScribeRepository }
      : {}),
    ...(options.clinicalScribeConsentMaterialProvider
      ? {
          consentMaterialProvider:
            options.clinicalScribeConsentMaterialProvider,
        }
      : {}),
    ...(options.clinicalScribeAudioStorage
      ? { audioStorage: options.clinicalScribeAudioStorage }
      : {}),
  });
}

async function authorizedRequest(
  request: FastifyRequest,
  options: ClinicalScribeRouteOptions,
  action: AuthorizationAction,
) {
  const context = contextFrom(request);
  const resolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "临床身份校验尚未配置。",
  );
  const principal = await resolver.resolve(request);
  requireAllowed(options.authorizationService, principal, action, context);
  return {
    context,
    actor: actorFrom(principal, context),
    service: serviceFrom(options),
  };
}

function publicSession(session: ClinicalScribeSession) {
  return {
    id: session.id,
    encounterId: session.encounterId,
    status: session.status,
    storageState: session.storageState,
    version: session.version,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    ...(session.stoppedAt ? { stoppedAt: session.stoppedAt } : {}),
    ...(session.consentWithdrawnAt
      ? { consentWithdrawnAt: session.consentWithdrawnAt }
      : {}),
    expiresAt: session.expiresAt,
    consent: {
      materialVersion: session.consent.materialVersion,
      subject: session.consent.subject,
      method: session.consent.method,
      confirmedAt: session.consent.confirmedAt,
    },
  };
}

export function registerClinicalScribeRoutes(
  app: FastifyInstance,
  options: ClinicalScribeRouteOptions,
): void {
  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/capability",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const capability = await authorized.service.getCapability({
        context: authorized.context,
        encounterId: params.encounterId,
      });
      return { data: { capability }, correlationId: request.id };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/session",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const session = await authorized.service.readCurrentSession({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { session: session ? publicSession(session) : null },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const body = startBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await authorized.service.startSession({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        consent: body.consent,
      });
      return {
        data: {
          session: publicSession(result.session),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/actions",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const body = recordingTransitionInputSchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await authorized.service.transitionSession({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        action: body.action,
        expectedVersion: body.expectedVersion,
      });
      return {
        data: {
          session: publicSession(result.session),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );
}
