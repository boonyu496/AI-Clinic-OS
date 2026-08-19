import type { FastifyInstance, FastifyRequest } from "fastify";
import { noteDraftInputSchema } from "../domain/clinical-note.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface ClinicalNoteRouteOptions {
  clinicalGateway?: ClinicalGateway;
  encounterNoteRepository?: EncounterNoteRepository;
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

function requireClinician(roles: readonly string[]): void {
  if (!roles.includes("CLINICIAN")) {
    throw new AppError(
      403,
      "CLINICIAN_ROLE_REQUIRED",
      "只有具备临床角色的用户可保存病历草稿。",
      false,
    );
  }
}

export function registerClinicalNoteRoutes(
  app: FastifyInstance,
  options: ClinicalNoteRouteOptions,
): void {
  app.get("/v1/encounters/:encounterId/note-draft", async (request) => {
    const context = requestContext(request);
    const encounterId = (request.params as { encounterId?: unknown })
      .encounterId;
    if (
      typeof encounterId !== "string" ||
      !/^[A-Za-z0-9.-]{1,64}$/.test(encounterId)
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Encounter 标识不正确。",
        false,
      );
    }

    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历草稿工作流尚未配置，系统不会读取草稿。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会读取草稿。",
    );
    const principal = await resolver.resolve(request);
    requireClinician(principal.roles);

    const encounter = await gateway.getEncounter(context, encounterId);
    const note = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
      actorId: principal.id,
      correlationId: request.id,
    });

    return { data: { note: note ?? null }, correlationId: request.id };
  });

  app.put("/v1/encounters/:encounterId/note-draft", async (request) => {
    const context = requestContext(request);
    const encounterId = (request.params as { encounterId?: unknown })
      .encounterId;
    if (
      typeof encounterId !== "string" ||
      !/^[A-Za-z0-9.-]{1,64}$/.test(encounterId)
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Encounter 标识不正确。",
        false,
      );
    }

    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历草稿工作流尚未配置，系统不会保存草稿。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会保存草稿。",
    );
    const principal = await resolver.resolve(request);
    requireClinician(principal.roles);

    const encounter = await gateway.getEncounter(context, encounterId);
    const draft = noteDraftInputSchema.parse(request.body);
    const saved = await repository.saveDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
      authorId: principal.id,
      idempotencyKey: idempotencyKey(request),
      draft,
      correlationId: request.id,
    });

    return { data: { note: saved }, correlationId: request.id };
  });
}
