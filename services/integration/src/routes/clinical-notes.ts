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
): Extract<
  ReturnType<AuthorizationService["authorize"]>,
  { outcome: "ALLOW" }
> {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });

  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前临床操作。",
      false,
    );
  }

  return decision;
}

/** ACI-0115 R5：角色归因来自本次服务端授权决策中实际使用的角色。 */
function auditActor(
  principal: AuthenticatedPrincipal,
  authorization: Extract<
    ReturnType<AuthorizationService["authorize"]>,
    { outcome: "ALLOW" }
  >,
): { actorId: string; actorRole: string } {
  return {
    actorId: principal.id,
    actorRole: authorization.authorizedRole,
  };
}

function requireClinicalAudit(options: ClinicalNoteRouteOptions): {
  audit: ClinicalRecordAuditRepository;
  operationKey: string;
} {
  const audit = requireConfigured(
    options.clinicalRecordAuditRepository,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床审计存储尚未配置，系统不会执行病历确认或补正。",
  );
  const operationKey = requireConfigured(
    options.clinicalAuditOperationKey,
    "CLINICAL_AUDIT_UNCONFIGURED",
    "临床审计操作密钥尚未配置，系统不会执行病历确认或补正。",
  );
  return { audit, operationKey };
}

/**
 * operationId = HMAC-SHA-256(托管密钥, action:tenant:clinic:patient:幂等键)。
 * 同一幂等业务操作的重试共享同一 operationId，支撑审计终态去重与对账。
 */
function auditOperationId(
  operationKey: string,
  parts: {
    action: ClinicalRecordAuditAction;
    context: { tenantId: string; clinicId: string };
    patientId: string;
    uniquePart: string;
  },
): string {
  return createHmac("sha256", operationKey)
    .update(
      [
        parts.action,
        parts.context.tenantId,
        parts.context.clinicId,
        parts.patientId,
        parts.uniquePart,
      ].join(":"),
    )
    .digest("hex");
}

/**
 * 审计写入失败一律 fail-closed：写侧在状态迁移前失败时不会触达存储；
 * 状态已迁移后的审计失败返回可重试 503，同一 Idempotency-Key 可安全重放。
 */
async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
): Promise<void> {
  try {
    await audit.append(input);
  } catch (cause) {
    throw new AppError(
      503,
      "CLINICAL_AUDIT_WRITE_FAILED",
      "临床审计写入失败，操作未获审计确认，请使用相同幂等键重试。",
      true,
      { cause },
    );
  }
}

/** 网关/存储失败分类：可重试错误记 OUTCOME_UNKNOWN；确定性拒绝记 FAILED。 */
function terminalOutcomeFor(error: unknown): {
  outcome: "FAILED" | "OUTCOME_UNKNOWN";
  failureCode: string;
} {
  if (error instanceof AppError) {
    return {
      outcome: error.retryable ? "OUTCOME_UNKNOWN" : "FAILED",
      failureCode: error.code,
    };
  }
  return {
    outcome: "OUTCOME_UNKNOWN",
    failureCode: "CLINICAL_NOTE_TRANSITION_OUTCOME_UNKNOWN",
  };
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

  /**
   * ACI-0115 R1：医生专属显式确认动作。普通保存路径永远不会调用本端点；
   * 审计编排 ATTEMPTED -> SUCCEEDED/FAILED/OUTCOME_UNKNOWN，写入失败 fail-closed。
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
    const authorization = requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_CONFIRM,
      context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, authorization);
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
    try {
      result = await repository.confirmNote({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        idempotencyKey: key,
        correlationId: request.id,
      });
    } catch (error) {
      const terminal = terminalOutcomeFor(error);
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "NOTE_CONFIRM",
        outcome: terminal.outcome,
        failureCode: terminal.failureCode,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "EncounterNote",
        idempotencyKey: key,
        operationId,
      });
      throw error;
    }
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
   * reasonCode 必填；审计编排同确认路径，写入失败 fail-closed。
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
    const authorization = requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_NOTE_CORRECT,
      context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, authorization);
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
    } catch (error) {
      const terminal = terminalOutcomeFor(error);
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "NOTE_CORRECTION",
        outcome: terminal.outcome,
        failureCode: terminal.failureCode,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "EncounterNote",
        idempotencyKey: key,
        operationId,
      });
      throw error;
    }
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
