import { createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  noteCorrectionInputSchema,
  noteDraftInputSchema,
} from "../domain/clinical-note.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type {
  ClinicalRecordAuditAction,
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface ClinicalNoteRouteOptions {
  clinicalGateway?: ClinicalGateway;
  encounterNoteRepository?: EncounterNoteRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
  clinicalAuditOperationKey?: string;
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
    if (
      action === authorizationActionIds.CLINICAL_NOTE_CONFIRM ||
      action === authorizationActionIds.CLINICAL_NOTE_CORRECT
    ) {
      if (
        decision.reason === "CLINICAL_QUALIFICATION_REQUIRED" ||
        decision.reason === "ROLE_ASSIGNMENT_REQUIRED"
      ) {
        throw new AppError(
          403,
          "CLINICAL_INSUFFICIENT_QUALIFICATION",
          "仅具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的执业医生有权确认或补正病历。",
          false,
        );
      }
    }
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前临床操作。",
      false,
    );
  }
}

/** ACI-0115 R5：审计主体角色来自服务端可信身份分配，不得依赖客户端声明。 */
function auditActor(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): { actorId: string; actorRole: string } {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId &&
      item.role === "DOCTOR",
  );
  return {
    actorId: principal.id,
    actorRole: assignment ? assignment.role : "DOCTOR",
  };
}

function requireClinicalAudit(options: ClinicalNoteRouteOptions): {
  audit: ClinicalRecordAuditRepository;
  operationKey: string;
} {
  const audit = requireConfigured(
    options.clinicalRecordAuditRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床操作审计尚未配置，系统不会执行病历确认或补正。",
  );
  const operationKey = requireConfigured(
    options.clinicalAuditOperationKey,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床操作审计密匙尚未配置，系统不会执行病历确认或补正。",
  );
  return { audit, operationKey };
}

function auditOperationId(
  operationKey: string,
  params: {
    action: ClinicalRecordAuditAction;
    context: { tenantId: string; clinicId: string };
    patientId: string;
    uniquePart: string;
  },
): string {
  return createHmac("sha256", operationKey)
    .update(
      [
        params.action,
        params.context.tenantId,
        params.context.clinicId,
        params.patientId,
        params.uniquePart,
      ].join(":"),
    )
    .digest("hex");
}

async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
): Promise<void> {
  try {
    await audit.append(input);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      503,
      "CLINICAL_AUDIT_WRITE_FAILED",
      "临床审计写入失败，系统拒绝执行病历状态变更（fail-closed）。",
      true,
    );
  }
}

function terminalOutcomeFor(error: unknown): {
  outcome: "FAILED" | "OUTCOME_UNKNOWN";
  failureCode?: string;
} {
  if (error instanceof AppError) {
    if (error.statusCode < 500) {
      return { outcome: "FAILED", failureCode: error.code };
    }
    return { outcome: "OUTCOME_UNKNOWN", failureCode: error.code };
  }
  return { outcome: "OUTCOME_UNKNOWN", failureCode: "UNHANDLED_ERROR" };
}

function noteWriteOutcomeUnknown(): AppError {
  return new AppError(
    503,
    "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    "正式病历写入结果尚未核实。请保留原幂等键，勿以新键重试；由同权限医师对账后恢复。",
    true,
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

export function registerClinicalNoteRoutes(
  app: FastifyInstance,
  options: ClinicalNoteRouteOptions,
): void {
  app.get("/v1/encounters/:encounterId/note-draft", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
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
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会读取草稿。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_DRAFT_READ,
      context,
    );

    const encounter = await gateway.getEncounter(context, currentEncounterId);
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
    const currentEncounterId = encounterId(request);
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
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会保存草稿。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_DRAFT_WRITE,
      context,
    );

    const encounter = await gateway.getEncounter(context, currentEncounterId);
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

  app.get(
    "/v1/encounters/:encounterId/note-confirm-operations/:idempotencyKey",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const key = idempotencyKeySchema.parse(
        (request.params as { idempotencyKey?: unknown }).idempotencyKey,
      );
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "CLINICAL_IDENTITY_UNCONFIGURED",
        "临床身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "CLINICAL_AUTHORIZATION_UNCONFIGURED",
        "临床授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.CLINICAL_NOTE_CONFIRM,
        context,
      );
      const { audit, operationKey } = requireClinicalAudit(options);
      const read = requireConfigured(
        audit.findNoteOperationOutcome?.bind(audit),
        "CLINICAL_NOTE_OPERATION_READ_UNCONFIGURED",
        "正式病历操作核对尚未配置。",
      );
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const operationId = auditOperationId(operationKey, {
        action: "NOTE_CONFIRM",
        context,
        patientId: encounter.patientId,
        uniquePart: key,
      });
      const outcome = await read({
        ...context,
        actorId: principal.id,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        operationId,
        action: "NOTE_CONFIRM",
      });
      await appendAuditOrThrow(audit, {
        ...context,
        ...auditActor(principal, context),
        correlationId: request.id,
        action: "NOTE_OPERATION_READ",
        outcome: outcome.status === "NOT_FOUND" ? "FAILED" : "SUCCEEDED",
        ...(outcome.status === "NOT_FOUND"
          ? { failureCode: "CLINICAL_NOTE_OPERATION_NOT_FOUND" }
          : {}),
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "EncounterNote",
        idempotencyKey: key,
      });
      if (outcome.status === "NOT_FOUND") {
        throw new AppError(
          404,
          "CLINICAL_NOTE_OPERATION_NOT_FOUND",
          "当前主体下没有可核实的病历确认操作；未见记录不证明写入失败。",
          false,
        );
      }
      return { data: { operationId, ...outcome }, correlationId: request.id };
    },
  );

  /**
   * ACI-0115 R1：医生显式确认动作。草稿推进为 CLINICIAN_CONFIRMED 并生成 revision 0 快照；
   * 仅 DOCTOR 且具备 PHYSICIAN 资格可执行；审计全链路覆盖（ATTEMPTED -> SUCCEEDED/FAILED），
   * 写前或本地事务内审计失败必须拒绝状态变更；提交后的终态审计失败返回 OUTCOME_UNKNOWN。
   */
  app.post("/v1/encounters/:encounterId/note-confirm", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历确认工作流尚未配置，系统不会执行病历确认。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会执行病历确认。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会执行病历确认。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_CONFIRM,
      context,
    );
    const syncFormalNote = requireConfigured(
      gateway.syncFormalNote?.bind(gateway),
      "CLINICAL_FORMAL_NOTE_SYNC_UNCONFIGURED",
      "正式病历同步尚未配置，系统不会确认病历。",
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const key = idempotencyKey(request);

    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const operationId = auditOperationId(operationKey, {
      action: "NOTE_CONFIRM",
      context,
      patientId: encounter.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(audit, {
      ...context,
      ...actor,
      correlationId: request.id,
      action: "NOTE_CONFIRM",
      outcome: "ATTEMPTED",
      patientId: encounter.patientId,
      encounterId: encounter.id,
      resourceType: "EncounterNote",
      idempotencyKey: key,
      operationId,
    });

    let result;
    let localWriteCompleted = false;
    try {
      result = await repository.confirmNote({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        idempotencyKey: key,
        correlationId: request.id,
      });
      localWriteCompleted = true;

      await syncFormalNote({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        authorId: principal.id,
        revisionNo: result.revision.revisionNo,
        action: "CONFIRM",
        note: {
          subjective: result.note.subjective,
          objective: result.note.objective,
          assessment: result.note.assessment,
          plan: result.note.plan,
        },
        idempotencyReference: key,
      });
    } catch (error) {
      const terminal = localWriteCompleted
        ? {
            outcome: "OUTCOME_UNKNOWN" as const,
            failureCode: "FHIR_SYNC_FAILED",
          }
        : terminalOutcomeFor(error);
      let auditFailure: unknown;
      try {
        await appendAuditOrThrow(audit, {
          ...context,
          ...actor,
          correlationId: request.id,
          action: "NOTE_CONFIRM",
          outcome: terminal.outcome,
          ...(terminal.failureCode
            ? { failureCode: terminal.failureCode }
            : {}),
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "EncounterNote",
          idempotencyKey: key,
          operationId,
        });
      } catch (auditError) {
        auditFailure = auditError;
      }
      if (terminal.outcome === "OUTCOME_UNKNOWN") {
        throw noteWriteOutcomeUnknown();
      }
      if (auditFailure) throw auditFailure;
      throw error;
    }
    try {
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "NOTE_CONFIRM",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "EncounterNote",
        resourceId: result.revision.id,
        idempotencyKey: key,
        operationId,
      });
    } catch {
      throw noteWriteOutcomeUnknown();
    }

    return {
      data: {
        note: result.note,
        revision: result.revision,
        replayed: result.replayed,
      },
      correlationId: request.id,
    };
  });

  /**
   * ACI-0115 R2-R5：医生专属补正动作。追加修订、原稿不可变；
   * reasonCode 必填；审计编排同确认路径，写后结果不明保留原操作键。
   */
  app.post("/v1/encounters/:encounterId/note-corrections", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历补正工作流尚未配置，系统不会执行病历补正。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会执行病历补正。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会执行病历补正。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_CORRECT,
      context,
    );
    const syncFormalNote = requireConfigured(
      gateway.syncFormalNote?.bind(gateway),
      "CLINICAL_FORMAL_NOTE_SYNC_UNCONFIGURED",
      "正式病历同步尚未配置，系统不会补正病历。",
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const key = idempotencyKey(request);
    const correction = noteCorrectionInputSchema.parse(request.body);

    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const operationId = auditOperationId(operationKey, {
      action: "NOTE_CORRECTION",
      context,
      patientId: encounter.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(audit, {
      ...context,
      ...actor,
      correlationId: request.id,
      action: "NOTE_CORRECTION",
      outcome: "ATTEMPTED",
      patientId: encounter.patientId,
      encounterId: encounter.id,
      resourceType: "EncounterNote",
      idempotencyKey: key,
      operationId,
    });

    let result;
    let localWriteCompleted = false;
    try {
      result = await repository.correctNote({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        idempotencyKey: key,
        correction,
        correlationId: request.id,
      });
      localWriteCompleted = true;

      await syncFormalNote({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        authorId: principal.id,
        revisionNo: result.revision.revisionNo,
        action:
          correction.reasonCode === "ENTERED_IN_ERROR"
            ? "ENTERED_IN_ERROR"
            : "AMEND",
        note: {
          subjective: result.note.subjective,
          objective: result.note.objective,
          assessment: result.note.assessment,
          plan: result.note.plan,
        },
        reasonCode: correction.reasonCode,
        reasonDetail: correction.reasonDetail,
        idempotencyReference: key,
      });
    } catch (error) {
      const terminal = localWriteCompleted
        ? {
            outcome: "OUTCOME_UNKNOWN" as const,
            failureCode: "FHIR_SYNC_FAILED",
          }
        : terminalOutcomeFor(error);
      let auditFailure: unknown;
      try {
        await appendAuditOrThrow(audit, {
          ...context,
          ...actor,
          correlationId: request.id,
          action: "NOTE_CORRECTION",
          outcome: terminal.outcome,
          ...(terminal.failureCode
            ? { failureCode: terminal.failureCode }
            : {}),
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "EncounterNote",
          idempotencyKey: key,
          operationId,
        });
      } catch (auditError) {
        auditFailure = auditError;
      }
      if (terminal.outcome === "OUTCOME_UNKNOWN") {
        throw noteWriteOutcomeUnknown();
      }
      if (auditFailure) throw auditFailure;
      throw error;
    }
    try {
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "NOTE_CORRECTION",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "EncounterNote",
        resourceId: result.revision.id,
        idempotencyKey: key,
        operationId,
      });
    } catch {
      throw noteWriteOutcomeUnknown();
    }

    return {
      data: {
        note: result.note,
        revision: result.revision,
        replayed: result.replayed,
      },
      correlationId: request.id,
    };
  });

  /** ACI-0115 R6：返回原稿与全部补正修订（按修订号升序），不做任何合并伪装。 */
  app.get("/v1/encounters/:encounterId/note-revisions", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历修订链工作流尚未配置，系统不会读取修订链。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "CLINICAL_IDENTITY_UNCONFIGURED",
      "临床身份校验尚未配置，系统不会读取修订链。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      "临床授权服务尚未配置，系统不会读取修订链。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_DRAFT_READ,
      context,
    );

    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const revisions = await repository.listRevisions({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });

    return { data: { revisions }, correlationId: request.id };
  });
}
