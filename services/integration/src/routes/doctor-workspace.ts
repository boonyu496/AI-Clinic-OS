import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  ResourceScope,
} from "../domain/authorization.js";
import type { DoctorWorkspaceView } from "../domain/doctor-workspace.js";
import { overlayIdentityConfirmation } from "../domain/doctor-workspace.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { WorkspaceAccessAuditRepository } from "../ports/workspace-access-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";

export interface DoctorWorkspaceRouteOptions {
  clinicalGateway?: ClinicalGateway;
  encounterNoteRepository?: EncounterNoteRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  workspaceAccessAuditRepository?: WorkspaceAccessAuditRepository;
  patientConfirmationGate?: PatientConfirmationGate;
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
  resourceScope: ResourceScope,
): void {
  const decision = authorizationService.authorize({
    principal,
    action: authorizationActionIds.DOCTOR_WORKSPACE_READ,
    resourceScope,
  });

  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权读取当前诊所范围内的患者工作台。",
      false,
    );
  }
}

export function registerDoctorWorkspaceRoutes(
  app: FastifyInstance,
  options: DoctorWorkspaceRouteOptions,
): void {
  app.post("/v1/doctor-workspace/visit-headers", async (request) => {
    const context = requestContext(request);
    const body = z
      .strictObject({
        encounterIds: z
          .array(z.string().regex(/^[A-Za-z0-9.-]{1,64}$/))
          .min(1)
          .max(30),
      })
      .parse(request.body);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const auditRepository = requireConfigured(
      options.workspaceAccessAuditRepository,
      "DOCTOR_WORKSPACE_AUDIT_UNCONFIGURED",
      "患者工作台读取审计尚未配置。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置。",
    );
    const principal = await principalResolver.resolve(request);
    requireAllowed(authorizationService, principal, context);
    const encounterIds = [...new Set(body.encounterIds)];
    const loaded = await Promise.all(
      encounterIds.map(async (id) => {
        try {
          const workspace = await gateway.getDoctorWorkspace(context, id);
          if (
            workspace.clinicId !== context.clinicId ||
            workspace.currentEncounter.id !== id ||
            workspace.currentEncounter.patientId !== workspace.patient.id
          ) {
            return undefined;
          }
          return {
            encounterId: id,
            patient: workspace.patient,
            encounter: workspace.currentEncounter,
          };
        } catch (error) {
          if (
            error instanceof AppError &&
            ([403, 404].includes(error.statusCode) ||
              (error.statusCode === 409 &&
                error.code === "ENCOUNTER_NOT_ACTIVE"))
          )
            return undefined;
          throw error;
        }
      }),
    );
    const headers = loaded.filter((item): item is NonNullable<typeof item> =>
      Boolean(item),
    );
    for (const item of headers) {
      await auditRepository.recordPatientHistoryRead({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        patientId: item.patient.id,
        encounterId: item.encounterId,
        actorId: principal.id,
        actorRole: "DOCTOR",
        correlationId: request.id,
        historyEncounterIds: [],
      });
    }
    return { data: { headers }, correlationId: request.id };
  });

  app.get("/v1/encounters/:encounterId/workspace", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const noteRepository = requireConfigured(
      options.encounterNoteRepository,
      "DOCTOR_WORKSPACE_WORKFLOW_UNCONFIGURED",
      "医生工作台工作层尚未配置，系统不会读取患者历史。",
    );
    const auditRepository = requireConfigured(
      options.workspaceAccessAuditRepository,
      "DOCTOR_WORKSPACE_AUDIT_UNCONFIGURED",
      "患者历史读取审计尚未配置，系统不会读取患者历史。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会读取患者历史。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会读取患者历史。",
    );
    const principal = await principalResolver.resolve(request);
    requireAllowed(authorizationService, principal, context);

    const workspace = await gateway.getDoctorWorkspace(
      context,
      currentEncounterId,
    );
    const historyEncounterIds = workspace.history.map((item) => item.id);
    const summaries = await noteRepository.findDraftSummaries({
      context,
      patientId: workspace.patient.id,
      encounterIds: historyEncounterIds,
    });
    const draftByEncounterId = new Map(
      summaries.map((summary) => [summary.encounterId, summary]),
    );
    let identityConfirmation = overlayIdentityConfirmation(false);
    if (options.patientConfirmationGate) {
      try {
        identityConfirmation = overlayIdentityConfirmation(
          await options.patientConfirmationGate.findBoundEncounter({
            context,
            patientId: workspace.patient.id,
            encounterId: currentEncounterId,
          }),
        );
      } catch {
        request.log.warn(
          {
            correlationId: request.id,
            errorCode: "PATIENT_CONFIRMATION_WORKSPACE_LOOKUP_FAILED",
          },
          "Patient confirmation workspace lookup skipped",
        );
        identityConfirmation = overlayIdentityConfirmation(false);
      }
    }
    const view: DoctorWorkspaceView = {
      ...workspace,
      patient: {
        ...workspace.patient,
        identityConfirmation,
      },
      history: workspace.history.map((item) => ({
        ...item,
        draftStatus: draftByEncounterId.has(item.id)
          ? "draft-present"
          : "no-working-draft",
      })),
    };

    await auditRepository.recordPatientHistoryRead({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      patientId: workspace.patient.id,
      encounterId: workspace.currentEncounter.id,
      actorId: principal.id,
      actorRole: "DOCTOR",
      correlationId: request.id,
      historyEncounterIds,
    });

    return { data: { workspace: view }, correlationId: request.id };
  });
}
