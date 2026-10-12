import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DiagnosisCatalogFormalService } from "../application/diagnosis-catalog-formal-service.js";
import { ClinicalRecordApplicationService } from "../application/clinical-record-application-service.js";
import {
  allergyCorrectionInputSchema,
  allergyRecordInputSchema,
  allergyVerificationInputSchema,
  careEncounterIdSchema,
  type ClinicalActor,
  parseIfMatchWeakEtag,
  safetyObservationRecordInputSchema,
  vitalSignCorrectionInputSchema,
  vitalSignInputSchema,
} from "../domain/clinical-records.js";
import { conditionRecordInputSchema } from "../domain/clinical-history.js";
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
import type { ClinicalAccessAuditRepository } from "../ports/clinical-access-audit-repository.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const encounterParamsSchema = z.object({
  encounterId: patientIdSchema,
});
const patientParamsSchema = z.object({ patientId: patientIdSchema });
const allergyParamsSchema = z.object({
  patientId: patientIdSchema,
  allergyId: patientIdSchema,
});
const vitalSignCorrectionParamsSchema = z.object({
  patientId: patientIdSchema,
  observationId: patientIdSchema,
});
const allergyCorrectionParamsSchema = z.object({
  patientId: patientIdSchema,
  allergyId: patientIdSchema,
});

export interface ClinicalRecordRouteOptions {
  clinicalRecordGateway?: ClinicalRecordGateway;
  clinicalAccessAuditRepository?: ClinicalAccessAuditRepository;
  clinicalWriteIntentRepository?: ClinicalWriteIntentRepository;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  diagnosisCatalogFormalService?: DiagnosisCatalogFormalService;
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

function careEncounterIdFrom(request: FastifyRequest): string {
  const header = firstHeader(request.headers["x-care-encounter-id"]);
  if (!header) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "缺少必要的 X-Care-Encounter-Id 请求头。",
      false,
    );
  }
  const parsed = careEncounterIdSchema.safeParse(header);
  if (!parsed.success) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "X-Care-Encounter-Id 格式非法。",
      false,
    );
  }
  return parsed.data;
}

function ifMatchFrom(request: FastifyRequest): string {
  const header = firstHeader(request.headers["if-match"]);
  try {
    return parseIfMatchWeakEtag(header);
  } catch (error) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      error instanceof Error ? error.message : "If-Match 请求头非法。",
      false,
    );
  }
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
      "无权执行当前临床记录操作。",
      false,
    );
  }
}

function clinicalActor(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
  physicianRequired: boolean,
): ClinicalActor {
  const eligible = principal.roleAssignments
    .filter(
      (item) =>
        item.active &&
        item.tenantId === context.tenantId &&
        item.clinicId === context.clinicId &&
        (item.role === "DOCTOR" || item.role === "NURSE") &&
        (!physicianRequired || item.role === "DOCTOR"),
    )
    .map((assignment) => ({
      assignment,
      qualification: principal.clinicalQualifications.find(
        (item) =>
          item.active &&
          item.tenantId === context.tenantId &&
          item.clinicId === context.clinicId &&
          item.type ===
            (assignment.role === "DOCTOR" ? "PHYSICIAN" : "REGISTERED_NURSE") &&
          item.practitionerReference?.startsWith("PractitionerRole/"),
      ),
    }))
    .find((item) => item.qualification?.practitionerReference);
  if (!eligible?.qualification?.practitionerReference) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "缺少当前诊所有效临床资格或 PractitionerRole 绑定。",
      false,
    );
  }
  const role = eligible.assignment.role;
  if (role !== "DOCTOR" && role !== "NURSE") {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "缺少当前诊所有效临床资格或 PractitionerRole 绑定。",
      false,
    );
  }
  return {
    id: principal.id,
    role,
    practitionerRoleReference: eligible.qualification
      .practitionerReference as `PractitionerRole/${string}`,
  };
}

function buildService(options: ClinicalRecordRouteOptions) {
  const gateway = requireConfigured(
    options.clinicalRecordGateway,
    "CLINICAL_PLATFORM_UNCONFIGURED",
    "临床数据平台尚未配置。",
  );
  const accessAuditRepository = requireConfigured(
    options.clinicalAccessAuditRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床读取审计尚未配置。",
  );
  const writeIntentRepository = requireConfigured(
    options.clinicalWriteIntentRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床写入审计与对账仓储尚未配置。",
  );
  return new ClinicalRecordApplicationService({
    gateway,
    accessAuditRepository,
    writeIntentRepository,
    ...(options.diagnosisCatalogFormalService
      ? { diagnosisCatalogFormalService: options.diagnosisCatalogFormalService }
      : {}),
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
  });
}

async function authorizedRequest(
  request: FastifyRequest,
  options: ClinicalRecordRouteOptions,
  action: AuthorizationAction,
  physicianRequired = false,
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
    principal,
    actor: clinicalActor(principal, context, physicianRequired),
    service: buildService(options),
  };
}

export function registerClinicalRecordRoutes(
  app: FastifyInstance,
  options: ClinicalRecordRouteOptions,
): void {
  app.get("/v1/patients/:patientId/vital-signs", async (request) => {
    const params = patientParamsSchema.parse(request.params);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.VITAL_SIGN_READ,
    );
    const careEncounterId = careEncounterIdFrom(request);
    const items = await authorized.service.readVitalSigns({
      context: authorized.context,
      patientId: params.patientId,
      careEncounterId,
      actor: authorized.actor,
      correlationId: request.id,
    });
    return { data: { items }, correlationId: request.id };
  });

  app.post("/v1/encounters/:encounterId/vital-signs", async (request) => {
    const params = encounterParamsSchema.parse(request.params);
    const vitalSign = vitalSignInputSchema.parse(request.body);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.VITAL_SIGN_WRITE,
    );
    const item = await authorized.service.recordVitalSign({
      context: authorized.context,
      encounterId: params.encounterId,
      actor: authorized.actor,
      correlationId: request.id,
      idempotencyKey: idempotencyKeyFrom(request),
      vitalSign,
    });
    return { data: { item }, correlationId: request.id };
  });

  app.post("/v1/encounters/:encounterId/conditions", async (request) => {
    const params = encounterParamsSchema.parse(request.params);
    const condition = conditionRecordInputSchema.parse(request.body);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.CONDITION_CONFIRM,
      true,
    );
    const item = await authorized.service.confirmCondition({
      principal: authorized.principal,
      context: authorized.context,
      encounterId: params.encounterId,
      actor: authorized.actor,
      correlationId: request.id,
      idempotencyKey: idempotencyKeyFrom(request),
      condition: {
        ...condition,
        encounterId: params.encounterId,
      },
    });
    return { data: { item }, correlationId: request.id };
  });

  app.post(
    "/v1/encounters/:encounterId/safety-observations",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const body = safetyObservationRecordInputSchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CONDITION_CONFIRM,
        true,
      );
      const result = await authorized.service.confirmSafetyFacts({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        facts: body.facts,
        noKnownAllergy: body.noKnownAllergy,
        effectiveDateTime: body.effectiveDateTime,
      });
      return { data: result, correlationId: request.id };
    },
  );

  app.post(
    "/v1/patients/:patientId/vital-signs/:observationId/corrections",
    async (request) => {
      const params = vitalSignCorrectionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.VITAL_SIGN_CORRECT,
      );
      const careEncounterId = careEncounterIdFrom(request);
      const expectedVersion = ifMatchFrom(request);
      const idempotencyKey = idempotencyKeyFrom(request);
      const correction = vitalSignCorrectionInputSchema.parse(request.body);
      const item = await authorized.service.correctVitalSign({
        context: authorized.context,
        patientId: params.patientId,
        observationId: params.observationId,
        careEncounterId,
        expectedVersion,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey,
        correction,
      });
      return { data: { item }, correlationId: request.id };
    },
  );

  app.get("/v1/patients/:patientId/allergies", async (request) => {
    const params = patientParamsSchema.parse(request.params);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.ALLERGY_READ,
    );
    const careEncounterId = careEncounterIdFrom(request);
    const history = await authorized.service.readAllergies({
      context: authorized.context,
      patientId: params.patientId,
      careEncounterId,
      actor: authorized.actor,
      correlationId: request.id,
    });
    return { data: history, correlationId: request.id };
  });

  app.post("/v1/patients/:patientId/allergies", async (request) => {
    const params = patientParamsSchema.parse(request.params);
    const allergy = allergyRecordInputSchema.parse(request.body);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.ALLERGY_RECORD_UNCONFIRMED,
    );
    const item = await authorized.service.recordAllergy({
      context: authorized.context,
      patientId: params.patientId,
      actor: authorized.actor,
      correlationId: request.id,
      idempotencyKey: idempotencyKeyFrom(request),
      allergy,
    });
    return { data: { item }, correlationId: request.id };
  });

  app.post(
    "/v1/patients/:patientId/allergies/:allergyId/verify",
    async (request) => {
      const params = allergyParamsSchema.parse(request.params);
      const verification = allergyVerificationInputSchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.ALLERGY_VERIFY,
        true,
      );
      const item = await authorized.service.verifyAllergy({
        context: authorized.context,
        patientId: params.patientId,
        allergyId: params.allergyId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        verification,
      });
      return { data: { item }, correlationId: request.id };
    },
  );

  app.post(
    "/v1/patients/:patientId/allergies/:allergyId/corrections",
    async (request) => {
      const params = allergyCorrectionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.ALLERGY_CORRECT,
      );
      const careEncounterId = careEncounterIdFrom(request);
      const expectedVersion = ifMatchFrom(request);
      const idempotencyKey = idempotencyKeyFrom(request);
      const correction = allergyCorrectionInputSchema.parse(request.body);
      const item = await authorized.service.correctAllergy({
        context: authorized.context,
        patientId: params.patientId,
        allergyId: params.allergyId,
        careEncounterId,
        expectedVersion,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey,
        correction,
      });
      return { data: { item }, correlationId: request.id };
    },
  );

  app.get("/v1/encounters/:encounterId/clinical-history", async (request) => {
    const params = encounterParamsSchema.parse(request.params);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.CLINICAL_HISTORY_READ,
      true,
    );
    const history = await authorized.service.readClinicalHistory({
      context: authorized.context,
      encounterId: params.encounterId,
      actor: authorized.actor,
      correlationId: request.id,
    });
    return { data: { history }, correlationId: request.id };
  });
}
