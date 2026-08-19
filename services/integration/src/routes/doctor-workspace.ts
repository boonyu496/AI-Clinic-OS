import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DoctorWorkspaceView } from "../domain/doctor-workspace.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { WorkspaceAccessAuditRepository } from "../ports/workspace-access-audit-repository.js";

export interface DoctorWorkspaceRouteOptions {
  clinicalGateway?: ClinicalGateway;
  encounterNoteRepository?: EncounterNoteRepository;
  principalResolver?: PrincipalResolver;
  workspaceAccessAuditRepository?: WorkspaceAccessAuditRepository;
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

function requireClinician(roles: readonly string[]): void {
  if (!roles.includes("CLINICIAN")) {
    throw new AppError(
      403,
      "CLINICIAN_ROLE_REQUIRED",
      "只有具备临床角色的用户可读取医生工作台。",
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
      "无权读取当前诊所范围内的患者工作台。",
      false,
    );
  }
}

export function registerDoctorWorkspaceRoutes(
  app: FastifyInstance,
  options: DoctorWorkspaceRouteOptions,
): void {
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
    const principal = await principalResolver.resolve(request);
    requireClinician(principal.roles);
    requireClinicalScope(principal, context);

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
    const view: DoctorWorkspaceView = {
      ...workspace,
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
      actorRole: "CLINICIAN",
      correlationId: request.id,
      historyEncounterIds,
    });

    return { data: { workspace: view }, correlationId: request.id };
  });
}
