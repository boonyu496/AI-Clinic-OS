import type { FastifyInstance, FastifyRequest } from "fastify";
import { EncounterCompletionApplicationService } from "../application/encounter-completion-application-service.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { encounterCompletionInputSchema } from "../domain/encounter-completion.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
  startEncounterSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { BillingProvider } from "../ports/billing-provider.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import type { EncounterAccessAuditRepository } from "../ports/encounter-access-audit-repository.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { StockPostingRepository } from "../ports/stock-posting.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";
import { tryProjectWaitingIntake } from "../application/today-task-projection.js";

export interface EncounterRouteOptions {
  clinicalGateway?: ClinicalGateway;
  clinicalRecordGateway?: ClinicalRecordGateway;
  clinicalWriteIntentRepository?: ClinicalWriteIntentRepository;
  encounterNoteRepository?: EncounterNoteRepository;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  billingProvider?: BillingProvider;
  dispenseVerificationRepository?: DispenseVerificationRepository;
  stockPostingRepository?: StockPostingRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  patientConfirmationGate?: PatientConfirmationGate;
  patientConfirmationAuditRepository?: PatientConfirmationAuditRepository;
  encounterAccessAuditRepository?: EncounterAccessAuditRepository;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
  now?: () => Date;
}

function completionActor(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): { id: string; role: "DOCTOR" } {
  const doctor = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.role === "DOCTOR" &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  const qualification = principal.clinicalQualifications.find(
    (item) =>
      item.active &&
      item.type === "PHYSICIAN" &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId &&
      item.practitionerReference?.startsWith("PractitionerRole/"),
  );
  if (!doctor || !qualification) {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "缺少当前诊所有效医生资格或 PractitionerRole 绑定。",
      false,
    );
  }
  return { id: principal.id, role: "DOCTOR" };
}

function completionService(options: EncounterRouteOptions) {
  return new EncounterCompletionApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    ),
    clinicalRecordGateway: requireConfigured(
      options.clinicalRecordGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床事实核验能力尚未配置。",
    ),
    encounterNoteRepository: requireConfigured(
      options.encounterNoteRepository,
      "ENCOUNTER_COMPLETION_WORKFLOW_UNCONFIGURED",
      "正式病历状态仓储尚未配置。",
    ),
    prescriptionDraftRepository: requireConfigured(
      options.prescriptionDraftRepository,
      "ENCOUNTER_COMPLETION_WORKFLOW_UNCONFIGURED",
      "处方决策状态仓储尚未配置。",
    ),
    billingProvider: requireConfigured(
      options.billingProvider,
      "BILLING_PROVIDER_UNCONFIGURED",
      "经营收费来源尚未配置。",
    ),
    dispenseVerificationRepository: requireConfigured(
      options.dispenseVerificationRepository,
      "DISPENSE_WORKFLOW_UNCONFIGURED",
      "发药核验仓储尚未配置。",
    ),
    stockPostingRepository: requireConfigured(
      options.stockPostingRepository,
      "STOCK_POSTING_UNCONFIGURED",
      "库存过账仓储尚未配置。",
    ),
    patientConfirmationGate: requireConfigured(
      options.patientConfirmationGate,
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",
      "患者确认门禁尚未配置。",
    ),
    writeIntentRepository: requireConfigured(
      options.clinicalWriteIntentRepository,
      "CLINICAL_AUDIT_UNCONFIGURED",
      "接诊完成审计与对账仓储尚未配置。",
    ),
  });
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
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前接诊流程操作。",
      false,
    );
  }
}

function auditActorRole(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
) {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  if (!assignment) {
    throw new AppError(
      403,
      "CLINICAL_ACCESS_FORBIDDEN",
      "无权执行当前接诊流程操作。",
      false,
    );
  }
  return assignment.role;
}

function resolveAuthorizedDependencies(
  request: FastifyRequest,
  options: EncounterRouteOptions,
  action: AuthorizationAction,
) {
  const context = requestContext(request);
  const gateway = requireConfigured(
    options.clinicalGateway,
    "CLINICAL_PLATFORM_UNCONFIGURED",
    "临床数据平台尚未配置。",
  );
  const principalResolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "临床身份校验尚未配置，系统不会执行接诊流程操作。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "CLINICAL_AUTHORIZATION_UNCONFIGURED",
    "临床授权服务尚未配置，系统不会执行接诊流程操作。",
  );

  return { context, gateway, principalResolver, authorizationService, action };
}

function resolveConfirmationDependencies(options: EncounterRouteOptions) {
  return {
    patientConfirmationGate: requireConfigured(
      options.patientConfirmationGate?.withAuditTransaction
        ? options.patientConfirmationGate
        : undefined,
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",
      "患者确认门禁尚未配置，系统不会创建接诊。",
    ),
    patientConfirmationAuditRepository: requireConfigured(
      options.patientConfirmationAuditRepository,
      "PATIENT_CONFIRMATION_AUDIT_UNCONFIGURED",
      "患者确认审计尚未配置，系统不会创建接诊。",
    ),
  };
}

async function requireAuditWrite(
  operation: () => Promise<void>,
  code: string,
  message: string,
): Promise<void> {
  try {
    await operation();
  } catch {
    throw new AppError(503, code, message, true);
  }
}

export function registerEncounterRoutes(
  app: FastifyInstance,
  options: EncounterRouteOptions,
): void {
  app.post("/v1/encounters", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const confirmationDependencies = resolveConfirmationDependencies(options);
    const input = startEncounterSchema.parse(request.body);
    const encounterIdempotencyKey = idempotencyKey(request);

    await confirmationDependencies.patientConfirmationGate
      .withAuditTransaction!(async (gate, audit) => {
      await gate.bindToEncounter({
        context: dependencies.context,
        patientId: input.patientId,
        actorId: principal.id,
        confirmationId: input.confirmationId,
        encounterIdempotencyKey,
      });
      await requireAuditWrite(
        () =>
          audit.recordEncounterBinding({
            context: dependencies.context,
            patientId: input.patientId,
            actorId: principal.id,
            actorRole: auditActorRole(principal, dependencies.context),
            confirmationId: input.confirmationId,
            correlationId: request.id,
            encounterIdempotencyKey,
          }),
        "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
        "患者确认绑定审计暂时不可用，未创建接诊。",
      );
    }).catch((error: unknown) => {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "SQL_COMMIT_OUTCOME_UNKNOWN"
      ) {
        throw new AppError(
          503,
          "ENCOUNTER_START_OUTCOME_UNKNOWN",
          "原操作提交结果不明，请保留原操作键核对，勿使用新键重试。",
          false,
        );
      }
      throw error;
    });
    let encounter;
    try {
      encounter = await dependencies.gateway.startEncounter(
        dependencies.context,
        input.patientId,
        encounterIdempotencyKey,
      );
      await confirmationDependencies.patientConfirmationGate.attachBoundEncounter(
        {
          context: dependencies.context,
          patientId: input.patientId,
          actorId: principal.id,
          confirmationId: input.confirmationId,
          encounterId: encounter.id,
        },
      );
    } catch {
      throw new AppError(
        503,
        "ENCOUNTER_START_OUTCOME_UNKNOWN",
        "接诊结果尚未核实，请保留原操作键与患者确认回执，先核对原操作，勿另建接诊。",
        false,
      );
    }
    if (options.todayTaskProjectionRepository) {
      const projection = await tryProjectWaitingIntake({
        repository: options.todayTaskProjectionRepository,
        context: dependencies.context,
        encounter,
        ...(options.now ? { now: options.now() } : {}),
      });
      if (projection === "skipped") {
        request.log.warn(
          {
            correlationId: request.id,
            errorCode: "TODAY_BOARD_PROJECTION_FAILED",
          },
          "Today board projection skipped after Encounter create",
        );
      }
    }

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters/start/reconcile", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_CREATE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const {
      patientConfirmationGate: gate,
      patientConfirmationAuditRepository: audit,
    } = resolveConfirmationDependencies(options);
    const input = startEncounterSchema.parse(request.body);
    const key = idempotencyKey(request);
    const lookup = requireConfigured(
      gate.readEncounterRequest?.bind(gate),
      "ENCOUNTER_RECONCILIATION_UNCONFIGURED",
      "接诊原操作核对尚未配置。",
    );
    const find = requireConfigured(
      dependencies.gateway.findStartedEncounter?.bind(dependencies.gateway),
      "ENCOUNTER_RECONCILIATION_UNCONFIGURED",
      "接诊原操作核对尚未配置。",
    );
    const original = await lookup({
      context: dependencies.context,
      patientId: input.patientId,
      actorId: principal.id,
      confirmationId: input.confirmationId,
      encounterIdempotencyKey: key,
    });
    const reconcileAudit = requireConfigured(
      audit.recordEncounterReconciliation?.bind(audit),
      "ENCOUNTER_RECONCILIATION_UNCONFIGURED",
      "接诊核对审计尚未配置。",
    );
    const encounter = await find(dependencies.context, input.patientId, key);
    if (original.encounterId && original.encounterId !== encounter?.id) {
      throw new AppError(
        503,
        "ENCOUNTER_START_OUTCOME_UNKNOWN",
        "平台查询结果与原接诊引用不一致，请保留原操作并交由受控核对。",
        false,
      );
    }
    await requireAuditWrite(
      () =>
        reconcileAudit({
          context: dependencies.context,
          patientId: input.patientId,
          actorId: principal.id,
          actorRole: auditActorRole(principal, dependencies.context),
          confirmationId: input.confirmationId,
          correlationId: request.id,
          encounterIdempotencyKey: key,
          result: encounter ? "FOUND" : "ABSENT",
          ...(encounter ? { encounterId: encounter.id } : {}),
        }),
      "ENCOUNTER_RECONCILIATION_AUDIT_FAILED",
      "接诊核对审计失败，未返回核对结果。",
    );
    if (!encounter)
      return {
        data: { status: "CONFIRMED_ABSENT" as const },
        correlationId: request.id,
      };
    await gate.attachBoundEncounter({
      context: dependencies.context,
      patientId: input.patientId,
      actorId: principal.id,
      confirmationId: input.confirmationId,
      encounterId: encounter.id,
    });
    if (options.todayTaskProjectionRepository) {
      await tryProjectWaitingIntake({
        repository: options.todayTaskProjectionRepository,
        context: dependencies.context,
        encounter,
        ...(options.now ? { now: options.now() } : {}),
      });
    }
    return {
      data: { status: "SUCCEEDED" as const, encounter },
      correlationId: request.id,
    };
  });

  app.get("/v1/encounters/:encounterId", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_READ,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    const auditRepository = requireConfigured(
      options.encounterAccessAuditRepository,
      "ENCOUNTER_AUDIT_UNCONFIGURED",
      "接诊读取审计尚未配置，系统不会返回接诊信息。",
    );
    const id = encounterId(request);
    const encounter = await dependencies.gateway.getEncounter(
      dependencies.context,
      id,
    );

    await requireAuditWrite(
      () =>
        auditRepository.recordEncounterSummaryRead({
          tenantId: dependencies.context.tenantId,
          clinicId: dependencies.context.clinicId,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          actorId: principal.id,
          actorRole: auditActorRole(principal, dependencies.context),
          correlationId: request.id,
        }),
      "ENCOUNTER_ACCESS_AUDIT_FAILED",
      "接诊读取审计暂时不可用，未返回接诊摘要。",
    );

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters/:encounterId/complete", async (request) => {
    const dependencies = resolveAuthorizedDependencies(
      request,
      options,
      authorizationActionIds.ENCOUNTER_COMPLETE,
    );
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(
      dependencies.authorizationService,
      principal,
      dependencies.action,
      dependencies.context,
    );
    encounterCompletionInputSchema.parse(request.body);
    const actor = completionActor(principal, dependencies.context);
    const result = await completionService(options).complete({
      context: dependencies.context,
      encounterId: encounterId(request),
      actorId: actor.id,
      actorRole: actor.role,
      correlationId: request.id,
      idempotencyKey: idempotencyKey(request),
      completedAt: (options.now ?? (() => new Date()))().toISOString(),
    });
    return { data: result, correlationId: request.id };
  });
}
