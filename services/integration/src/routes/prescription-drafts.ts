import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  FORMAL_PRESCRIPTION_SIGNING_BLOCKED,
  prescriptionDraftInputSchema,
  type FormalPrescriptionSigningGate,
  type PrescriptionDraft,
} from "../domain/prescription-draft.js";
import {
  evaluatePrescriptionSafety,
  type PrescriptionSafetyResult,
} from "../domain/prescription-safety.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface PrescriptionDraftRouteOptions {
  clinicalGateway?: ClinicalGateway;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  principalResolver?: PrincipalResolver;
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
      "只有具备临床角色的用户可读写处方草稿。",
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
      "无权访问当前诊所范围内的处方草稿。",
      false,
    );
  }
}

function safetyFor(
  draft: PrescriptionDraft | undefined,
): PrescriptionSafetyResult {
  return evaluatePrescriptionSafety({ items: draft?.items ?? [] });
}

function formalSigningGate(
  safety: PrescriptionSafetyResult,
): FormalPrescriptionSigningGate {
  const reasons = [
    "PRODUCTION_IDENTITY_UNAVAILABLE",
    "FHIR_MEDICATION_REQUEST_PROFILE_UNAVAILABLE",
    "IMMUTABLE_AUDIT_UNAVAILABLE",
    "FAILURE_RETRY_SEMANTICS_UNVALIDATED",
    ...(safety.blockingFindings.length > 0 ? ["SAFETY_BLOCKERS_PRESENT"] : []),
  ];
  return {
    state: FORMAL_PRESCRIPTION_SIGNING_BLOCKED,
    message:
      "Formal prescription signing is not available in the current environment. Draft safety results do not create a signed or authorized prescription.",
    reasons,
  };
}

function responseFor(draft: PrescriptionDraft | undefined) {
  const safety = safetyFor(draft);
  return {
    prescription: draft ?? null,
    safety,
    formalSigning: formalSigningGate(safety),
  };
}

/**
 * This route family manages working-layer drafts only. No endpoint in this module
 * signs or writes a FHIR MedicationRequest, authorizes dispensing, or touches inventory.
 */
export function registerPrescriptionDraftRoutes(
  app: FastifyInstance,
  options: PrescriptionDraftRouteOptions,
): void {
  app.get("/v1/encounters/:encounterId/prescription-draft", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_DRAFT_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置，系统不会读取草稿。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会读取处方草稿。",
    );
    const principal = await principalResolver.resolve(request);
    requireClinician(principal.roles);
    requireClinicalScope(principal, context);

    const currentEncounter = await gateway.getEncounter(
      context,
      currentEncounterId,
    );
    const prescription = await repository.findDraft({
      context,
      encounterId: currentEncounter.id,
      patientId: currentEncounter.patientId,
      actorId: principal.id,
      correlationId: request.id,
    });

    return { data: responseFor(prescription), correlationId: request.id };
  });

  app.put("/v1/encounters/:encounterId/prescription-draft", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_DRAFT_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置，系统不会保存草稿。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会保存处方草稿。",
    );
    const principal = await principalResolver.resolve(request);
    requireClinician(principal.roles);
    requireClinicalScope(principal, context);

    const currentEncounter = await gateway.getEncounter(
      context,
      currentEncounterId,
    );
    const draft = prescriptionDraftInputSchema.parse(request.body);
    const prescription = await repository.saveDraft({
      context,
      encounterId: currentEncounter.id,
      patientId: currentEncounter.patientId,
      authorId: principal.id,
      idempotencyKey: idempotencyKey(request),
      draft,
      correlationId: request.id,
    });

    return { data: responseFor(prescription), correlationId: request.id };
  });
}
