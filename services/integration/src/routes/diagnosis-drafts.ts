import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  diagnosisDraftInputSchema,
  FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED,
  type FormalDiagnosisConfirmationGate,
} from "../domain/diagnosis-draft.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { DiagnosisDraftRepository } from "../ports/diagnosis-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface DiagnosisDraftRouteOptions {
  clinicalGateway?: ClinicalGateway;
  diagnosisDraftRepository?: DiagnosisDraftRepository;
  principalResolver?: PrincipalResolver;
}

const formalConfirmationGate: FormalDiagnosisConfirmationGate = {
  state: FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED,
  message:
    "Formal diagnosis confirmation is not available in the current environment.",
};

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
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
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

function requireClinician(roles: readonly string[]): void {
  if (!roles.includes("CLINICIAN")) {
    throw new AppError(
      403,
      "CLINICIAN_ROLE_REQUIRED",
      "只有具备临床角色的用户可读写诊断草稿。",
      false,
    );
  }
}

function requireClinicalScope(
  principal: { tenantId: string; clinicIds: readonly string[] },
  context: { tenantId: string; clinicId: string },
): void {
  if (
    principal.tenantId !== context.tenantId ||
    !principal.clinicIds.includes(context.clinicId)
  ) {
    throw new AppError(
      403,
      "CLINICAL_SCOPE_FORBIDDEN",
      "无权访问当前诊所范围内的诊断草稿。",
      false,
    );
  }
}

export function registerDiagnosisDraftRoutes(
  app: FastifyInstance,
  options: DiagnosisDraftRouteOptions,
): void {
  app.get("/v1/encounters/:encounterId/diagnosis-draft", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.diagnosisDraftRepository,
      "DIAGNOSIS_DRAFT_WORKFLOW_UNCONFIGURED",
      "诊断草稿工作流尚未配置，系统不会读取草稿。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会读取诊断草稿。",
    );
    const principal = await principalResolver.resolve(request);
    requireClinician(principal.roles);
    requireClinicalScope(principal, context);

    const currentEncounter = await gateway.getEncounter(
      context,
      currentEncounterId,
    );
    const diagnosis = await repository.findDraft({
      context,
      encounterId: currentEncounter.id,
      patientId: currentEncounter.patientId,
      actorId: principal.id,
      correlationId: request.id,
    });

    return {
      data: {
        diagnosis: diagnosis ?? null,
        formalConfirmation: formalConfirmationGate,
      },
      correlationId: request.id,
    };
  });

  app.put("/v1/encounters/:encounterId/diagnosis-draft", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.diagnosisDraftRepository,
      "DIAGNOSIS_DRAFT_WORKFLOW_UNCONFIGURED",
      "诊断草稿工作流尚未配置，系统不会保存草稿。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会保存诊断草稿。",
    );
    const principal = await principalResolver.resolve(request);
    requireClinician(principal.roles);
    requireClinicalScope(principal, context);

    const currentEncounter = await gateway.getEncounter(
      context,
      currentEncounterId,
    );
    const draft = diagnosisDraftInputSchema.parse(request.body);
    const diagnosis = await repository.saveDraft({
      context,
      encounterId: currentEncounter.id,
      patientId: currentEncounter.patientId,
      authorId: principal.id,
      idempotencyKey: idempotencyKey(request),
      draft,
      correlationId: request.id,
    });

    return {
      data: { diagnosis, formalConfirmation: formalConfirmationGate },
      correlationId: request.id,
    };
  });
}
