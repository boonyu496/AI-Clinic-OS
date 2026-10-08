import { createHash, createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
  type RequestContext,
} from "../domain/patient.js";
import {
  bindCatalogItemToPrescriptionLine,
  PrescriptionCatalogBindError,
} from "../domain/prescription-usage.js";
import {
  copiedFromRejection,
  evaluateLineQuantityMismatch,
  evaluatePrescriptionSignGate,
  prescriptionDeclineInputSchema,
  prescriptionDraftWriteSchema,
  prescriptionSignInputSchema,
  prescriptionUiCopy,
  safetyResultHash,
  toSafetyLines,
} from "../domain/prescription.js";
import {
  assembleFormalPrescriptionPrintOrThrow,
  prescriptionPrintCopy,
  PrescriptionPrintDeniedError,
  renderFormalPrescriptionPrintHtml,
  prescriptionPrintModes,
  type PrescriptionPrintMode,
} from "../domain/prescription-print.js";
import { evaluatePrescriptionSafety } from "../domain/prescription-safety.js";
import {
  applySafetyFactSnapshot,
  assembleSafetyFactSnapshot,
  type SafetyFactSnapshot,
  type SafetyObservationDto,
} from "../domain/safety-fact-snapshot.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrescriptionSafetyAuditRepository } from "../ports/prescription-safety-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";
import {
  tryProjectDispensePending,
  tryProjectRxUnsigned,
} from "../application/today-task-projection.js";

export interface PrescriptionRouteOptions {
  clinicalGateway?: ClinicalGateway;
  clinicalRecordGateway?: ClinicalRecordGateway;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
  clinicalAuditOperationKey?: string;
  safetyRulePackProvider?: SafetyRulePackProvider;
  prescriptionSafetyAuditRepository?: PrescriptionSafetyAuditRepository;
  clinicProfileReadPort?: ClinicProfileReadPort;
  drugCatalogReader?: DrugCatalogReader;
  encounterNoteRepository?: EncounterNoteRepository | undefined;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
  now?: () => Date;
}

const evaluateBodySchema = z.strictObject({
  expectedVersion: z.number().int().min(1).optional(),
});

const DEFAULT_CLINIC_TIMEZONE = "Asia/Shanghai";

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
  const value = (request.params as { encounterId?: string }).encounterId;
  if (!value) {
    throw new AppError(400, "VALIDATION_ERROR", "缺少就诊标识。", false);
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
    if (action === authorizationActionIds.FORMAL_PRESCRIPTION_PRINT) {
      const role = principal.roleAssignments.find(
        (item) =>
          item.active &&
          item.tenantId === resourceScope.tenantId &&
          item.clinicId === resourceScope.clinicId,
      )?.role;
      const message =
        role === "CLINIC_ADMIN"
          ? prescriptionPrintCopy.adminCannotPrint
          : prescriptionPrintCopy.aiCannotPrint;
      throw new AppError(403, "PRESCRIPTION_PRINT_FORBIDDEN", message, false);
    }
    if (
      action === authorizationActionIds.FORMAL_PRESCRIPTION_SIGN ||
      action === authorizationActionIds.PRESCRIPTION_DRAFT_DECLINE
    ) {
      if (decision.reason === "ROLE_ASSIGNMENT_REQUIRED") {
        const role = principal.roleAssignments.find(
          (item) =>
            item.active &&
            item.tenantId === resourceScope.tenantId &&
            item.clinicId === resourceScope.clinicId,
        )?.role;
        const message =
          role === "NURSE"
            ? prescriptionUiCopy.nurseCannotSign
            : role === "CLINIC_ADMIN"
              ? prescriptionUiCopy.adminCannotSign
              : prescriptionUiCopy.aiCannotSign;
        throw new AppError(403, "PRESCRIPTION_SIGN_FORBIDDEN", message, false);
      }
      if (decision.reason === "CLINICAL_QUALIFICATION_REQUIRED") {
        throw new AppError(
          403,
          "PRESCRIPTION_SIGN_FORBIDDEN",
          prescriptionUiCopy.qualificationRequired,
          false,
        );
      }
    }
    throw new AppError(
      403,
      "PRESCRIPTION_ACCESS_FORBIDDEN",
      "无权执行当前处方操作。",
      false,
    );
  }
}

function auditActor(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): { actorId: string; actorRole: string } {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  return {
    actorId: principal.id,
    actorRole: assignment?.role ?? "UNKNOWN",
  };
}

function requireClinicalAudit(options: PrescriptionRouteOptions): {
  audit: ClinicalRecordAuditRepository;
  operationKey: string;
} {
  return {
    audit: requireConfigured(
      options.clinicalRecordAuditRepository,
      "PRESCRIPTION_AUDIT_UNCONFIGURED",
      "处方签方审计尚未配置，系统不会签署处方。",
    ),
    operationKey: requireConfigured(
      options.clinicalAuditOperationKey,
      "PRESCRIPTION_AUDIT_UNCONFIGURED",
      "处方签方审计密钥尚未配置，系统不会签署处方。",
    ),
  };
}

function auditOperationId(
  operationKey: string,
  parts: {
    action: string;
    context: ResourceScope;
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

async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
  failedMessage = "处方审计写入失败，签方未执行。",
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(503, "PRESCRIPTION_AUDIT_FAILED", failedMessage, true);
  }
}

function failureCodeOf(error: unknown): string {
  return error instanceof AppError ? error.code : "PRESCRIPTION_SIGN_FAILED";
}

async function clinicTimeZone(
  port: ClinicProfileReadPort | undefined,
  context: RequestContext,
): Promise<string> {
  if (!port) {
    return DEFAULT_CLINIC_TIMEZONE;
  }
  const result = await port.read(context);
  return result.profile?.timezone || DEFAULT_CLINIC_TIMEZONE;
}

async function loadPrescriptionSafetyObservations(
  gateway: ClinicalRecordGateway,
  context: RequestContext,
  patientId: string,
): Promise<readonly SafetyObservationDto[] | null> {
  try {
    return await gateway.listSafetyObservations(context, patientId);
  } catch {
    return null;
  }
}

async function captureSafetyFactSnapshot(input: {
  clinicalGateway: ClinicalGateway;
  clinicalRecordGateway: ClinicalRecordGateway;
  clinicProfileReadPort?: ClinicProfileReadPort;
  context: RequestContext;
  encounterId: string;
  patientId: string;
  actorId: string;
  correlationId: string;
  encounterNoteRepository?: EncounterNoteRepository | undefined;
  capturedAt: Date;
}): Promise<SafetyFactSnapshot> {
  const [
    workspace,
    allergies,
    conditions,
    medications,
    timeZone,
    observations,
    note,
  ] = await Promise.all([
    input.clinicalGateway.getDoctorWorkspace(input.context, input.encounterId),
    input.clinicalRecordGateway.listAllergies(input.context, input.patientId),
    input.clinicalRecordGateway.listConditions(input.context, input.patientId),
    input.clinicalRecordGateway.listMedicationRequests(
      input.context,
      input.patientId,
    ),
    clinicTimeZone(input.clinicProfileReadPort, input.context),
    loadPrescriptionSafetyObservations(
      input.clinicalRecordGateway,
      input.context,
      input.patientId,
    ),
    requireConfigured(
      input.encounterNoteRepository,
      "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED",
      "病历读取尚未配置，不能核验处方过敏事实。",
    ).findDraft({
      context: input.context,
      encounterId: input.encounterId,
      patientId: input.patientId,
      actorId: input.actorId,
      correlationId: input.correlationId,
    }),
  ]);
  if (workspace.patient.id !== input.patientId) {
    throw new AppError(
      409,
      "PRESCRIPTION_PATIENT_SCOPE_MISMATCH",
      "工作台患者与当前接诊患者不一致，不能评估处方安全。",
      false,
    );
  }
  const noteText =
    note && note.formalState !== "entered_in_error"
      ? [note.subjective, note.objective, note.assessment, note.plan]
          .filter(Boolean)
          .join("\n")
      : undefined;
  return assembleSafetyFactSnapshot({
    capturedAt: input.capturedAt.toISOString(),
    timeZone,
    patientId: input.patientId,
    encounterId: input.encounterId,
    allergies,
    conditions,
    medications,
    observations,
    ...(note && noteText !== undefined
      ? {
          clinicalNoteText: noteText,
          clinicalNoteContentHash: createHash("sha256")
            .update(`${note.provenance.contentHash}:${noteText}`)
            .digest("hex"),
        }
      : {}),
    ...(workspace.patient.birthDate
      ? { birthDate: workspace.patient.birthDate }
      : {}),
  });
}

async function stampPrescriptionDraftLines(input: {
  context: ResourceScope;
  body: unknown;
  drugCatalogReader?: DrugCatalogReader;
}) {
  const parsed = prescriptionDraftWriteSchema.parse(input.body);
  const catalogReader = requireConfigured(
    input.drugCatalogReader,
    "DRUG_CATALOG_UNCONFIGURED",
    "药品目录尚未配置，不能保存处方。",
  );
  const lines = [];
  for (const line of parsed.lines) {
    const catalog = await catalogReader.findById(
      input.context,
      line.catalogItemId,
    );
    try {
      const usage = bindCatalogItemToPrescriptionLine({ line, catalog });
      const quantity = evaluateLineQuantityMismatch(line, catalog?.doseProfile);
      if (quantity.isMismatch) {
        throw new AppError(
          409,
          "PRESCRIPTION_QUANTITY_MISMATCH",
          `${usage.drugDisplayName}：${quantity.message}`,
          false,
        );
      }
      lines.push({ ...line, ...usage });
    } catch (error) {
      if (error instanceof PrescriptionCatalogBindError) {
        throw new AppError(409, error.code, error.message, false);
      }
      throw error;
    }
  }
  return { ...parsed, lines };
}

export function registerPrescriptionRoutes(
  app: FastifyInstance,
  options: PrescriptionRouteOptions,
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
      "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "PRESCRIPTION_IDENTITY_UNCONFIGURED",
      "处方身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
      "处方授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.PRESCRIPTION_DRAFT_READ,
      context,
    );
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const draft = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    return {
      data: { prescription: draft ?? null, uiCopy: prescriptionUiCopy },
      correlationId: request.id,
    };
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
      "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "PRESCRIPTION_IDENTITY_UNCONFIGURED",
      "处方身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
      "处方授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.PRESCRIPTION_DRAFT_WRITE,
      context,
    );
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const draft = await stampPrescriptionDraftLines({
      context,
      body: request.body,
      ...(options.drugCatalogReader
        ? { drugCatalogReader: options.drugCatalogReader }
        : {}),
    });
    if (draft.copiedFrom) {
      const source = await repository.findDraft({
        context,
        encounterId: draft.copiedFrom.encounterId,
        patientId: encounter.patientId,
      });
      const rejection = copiedFromRejection({
        currentEncounterId: encounter.id,
        copiedFrom: draft.copiedFrom,
        source,
      });
      if (rejection) {
        throw new AppError(409, rejection.code, rejection.message, false);
      }
    }
    const saved = await repository.saveDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
      authorId: principal.id,
      idempotencyKey: idempotencyKey(request),
      draft,
      correlationId: request.id,
    });

    if (options.todayTaskProjectionRepository) {
      const projection = await tryProjectRxUnsigned({
        repository: options.todayTaskProjectionRepository,
        context,
        prescription: {
          id: saved.id,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          status: saved.status,
        },
        ...(options.now ? { now: options.now() } : {}),
      });
      if (projection === "skipped") {
        request.log.warn(
          {
            correlationId: request.id,
            errorCode: "TODAY_BOARD_PROJECTION_FAILED",
          },
          "Today board projection skipped after prescription draft save",
        );
      }
    }

    return { data: { prescription: saved }, correlationId: request.id };
  });

  app.post(
    "/v1/encounters/:encounterId/prescription-draft/evaluate",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const repository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "PRESCRIPTION_IDENTITY_UNCONFIGURED",
        "处方身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
        "处方授权服务尚未配置。",
      );
      const rulePackProvider = requireConfigured(
        options.safetyRulePackProvider,
        "PRESCRIPTION_SAFETY_RULE_PACK_UNCONFIGURED",
        "处方安全规则包尚未配置。",
      );
      const safetyAudit = requireConfigured(
        options.prescriptionSafetyAuditRepository,
        "PRESCRIPTION_SAFETY_AUDIT_UNCONFIGURED",
        "处方安全评估审计尚未配置。",
      );
      const clinicalRecordGateway = requireConfigured(
        options.clinicalRecordGateway,
        "CLINICAL_HISTORY_UNCONFIGURED",
        "临床事实读取尚未配置，不能生成处方安全快照。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.PRESCRIPTION_SAFETY_EVALUATE,
        context,
      );
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const draft = await repository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      if (!draft) {
        throw new AppError(
          404,
          "PRESCRIPTION_DRAFT_NOT_FOUND",
          "未找到当前接诊的处方草稿。",
          false,
        );
      }
      const body = evaluateBodySchema.parse(request.body ?? {});
      const capturedAt = options.now?.() ?? new Date();
      const snapshot = await captureSafetyFactSnapshot({
        clinicalGateway: gateway,
        clinicalRecordGateway,
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        correlationId: request.id,
        encounterNoteRepository: options.encounterNoteRepository,
        capturedAt,
        ...(options.clinicProfileReadPort
          ? { clinicProfileReadPort: options.clinicProfileReadPort }
          : {}),
      });
      const pack = await rulePackProvider.getActivePack(context);
      const evaluation = applySafetyFactSnapshot(
        evaluatePrescriptionSafety(
          {
            patientId: encounter.patientId,
            encounterId: encounter.id,
            actorQualification: "PHYSICIAN",
            patientContext: snapshot.patientContext,
            lines: toSafetyLines(draft.lines),
          },
          pack,
        ),
        snapshot,
      );
      try {
        await safetyAudit.recordEvaluation({
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          actorId: principal.id,
          actorRole: auditActor(principal, context).actorRole,
          correlationId: request.id,
          rulePackId: evaluation.rulePackId,
          rulePackVersion: evaluation.rulePackVersion,
          rulePackContentHash: evaluation.rulePackContentHash,
          overallOutcome: evaluation.overallOutcome,
          requestHash: draft.provenance.contentHash,
          resultHash: safetyResultHash(evaluation),
        });
      } catch {
        throw new AppError(
          503,
          "PRESCRIPTION_SAFETY_AUDIT_FAILED",
          "处方安全评估审计写入失败，结果未绑定。",
          true,
        );
      }
      const bound = await repository.bindSafety({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        ...(body.expectedVersion !== undefined
          ? { expectedVersion: body.expectedVersion }
          : {}),
        boundSafety: {
          overallOutcome: evaluation.overallOutcome,
          contentHash: draft.provenance.contentHash,
          resultHash: safetyResultHash(evaluation),
          rulePackId: evaluation.rulePackId,
          rulePackVersion: evaluation.rulePackVersion,
          rulePackContentHash: evaluation.rulePackContentHash,
          evaluatedAt: capturedAt.toISOString(),
          snapshotHash: snapshot.inputHash,
          snapshot,
        },
        correlationId: request.id,
      });
      return {
        data: {
          prescription: bound,
          evaluation,
          snapshot,
          draftOnly: bound.status !== "SIGNED",
        },
        correlationId: request.id,
      };
    },
  );

  app.post("/v1/encounters/:encounterId/prescription-sign", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "PRESCRIPTION_IDENTITY_UNCONFIGURED",
      "处方身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
      "处方授权服务尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.FORMAL_PRESCRIPTION_SIGN,
      context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const key = idempotencyKey(request);
    const sign = prescriptionSignInputSchema.parse(request.body ?? {});
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const existing = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    if (!existing) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    const signedReplay = existing.status === "SIGNED";
    if (
      !signedReplay &&
      sign.expectedVersion !== undefined &&
      sign.expectedVersion !== existing.version
    ) {
      throw new AppError(
        409,
        "PRESCRIPTION_VERSION_CONFLICT",
        "处方草稿版本冲突，请刷新后重新审阅。",
        false,
      );
    }
    if (!signedReplay) {
      const gate = evaluatePrescriptionSignGate({
        status: existing.status,
        contentHash: existing.provenance.contentHash,
        lines: existing.lines,
        practitionerDisplayName: principal.displayName ?? "",
        requirePractitionerName: true,
        ...(existing.boundSafety ? { boundSafety: existing.boundSafety } : {}),
        ...(sign.acknowledgmentCode
          ? { acknowledgmentCode: sign.acknowledgmentCode }
          : {}),
        ...(sign.acknowledgmentText
          ? { acknowledgmentText: sign.acknowledgmentText }
          : {}),
      });
      if (!gate.allowed) {
        throw new AppError(409, gate.code, gate.message, false);
      }
      const catalogReader = requireConfigured(
        options.drugCatalogReader,
        "DRUG_CATALOG_UNCONFIGURED",
        "药品目录尚未配置，不能核验处方总量。",
      );
      for (const line of existing.lines) {
        const catalog = await catalogReader.findById(
          context,
          line.catalogItemId,
        );
        try {
          bindCatalogItemToPrescriptionLine({ line, catalog });
        } catch (error) {
          if (error instanceof PrescriptionCatalogBindError) {
            throw new AppError(409, error.code, error.message, false);
          }
          throw error;
        }
        const quantity = evaluateLineQuantityMismatch(
          line,
          catalog?.doseProfile,
        );
        if (quantity.isMismatch || quantity.unverifiable) {
          throw new AppError(
            409,
            quantity.isMismatch
              ? "PRESCRIPTION_QUANTITY_MISMATCH"
              : "PRESCRIPTION_QUANTITY_UNVERIFIED",
            `${line.drugDisplayName}：${quantity.message}`,
            false,
          );
        }
      }
      if (existing.boundSafety?.snapshotHash) {
        const clinicalRecordGateway = requireConfigured(
          options.clinicalRecordGateway,
          "CLINICAL_HISTORY_UNCONFIGURED",
          "临床事实读取尚未配置，不能核验处方安全快照。",
        );
        const liveSnapshot = await captureSafetyFactSnapshot({
          clinicalGateway: gateway,
          clinicalRecordGateway,
          context,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          actorId: principal.id,
          correlationId: request.id,
          encounterNoteRepository: options.encounterNoteRepository,
          capturedAt: options.now?.() ?? new Date(),
          ...(options.clinicProfileReadPort
            ? { clinicProfileReadPort: options.clinicProfileReadPort }
            : {}),
        });
        if (liveSnapshot.inputHash !== existing.boundSafety.snapshotHash) {
          throw new AppError(
            409,
            "SAFETY_EVALUATION_MISSING_OR_STALE",
            "相关患者事实已变化，必须重新运行安全检查。",
            false,
          );
        }
      }
    }
    const syncFormalMedicationRequest = signedReplay
      ? undefined
      : requireConfigured(
          gateway.syncFormalMedicationRequest?.bind(gateway),
          "PRESCRIPTION_FORMAL_SYNC_UNCONFIGURED",
          "正式处方同步尚未配置，系统不会签署处方。",
        );
    const operationId = auditOperationId(operationKey, {
      action: "PRESCRIPTION_SIGN",
      context,
      patientId: encounter.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(audit, {
      ...context,
      ...actor,
      correlationId: request.id,
      action: "PRESCRIPTION_SIGN",
      outcome: "ATTEMPTED",
      patientId: encounter.patientId,
      encounterId: encounter.id,
      resourceType: "MedicationRequest",
      idempotencyKey: key,
      operationId,
    });
    try {
      if (!signedReplay) {
        const reserveSign = requireConfigured(
          repository.reserveSign?.bind(repository),
          "PRESCRIPTION_SIGN_INTENT_UNCONFIGURED",
          "正式处方签署预留尚未配置。",
        );
        await reserveSign({
          context,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          actorId: principal.id,
          idempotencyKey: key,
          expectedVersion: existing.version,
          expectedContentHash: existing.provenance.contentHash,
          expectedSafetyResultHash: existing.boundSafety?.resultHash,
          expectedSafetySnapshotHash: existing.boundSafety?.snapshotHash,
          sign,
          correlationId: request.id,
        });
      }
      const current = signedReplay
        ? existing
        : await repository.findDraft({
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
          });
      if (!current) {
        throw new AppError(
          409,
          "PRESCRIPTION_DRAFT_NOT_FOUND",
          "签署预留后处方草稿不可用。",
          false,
        );
      }
      const replayed = current.status === "SIGNED";
      const medicationRequestIds =
        !replayed && syncFormalMedicationRequest
          ? (
              await syncFormalMedicationRequest({
                context,
                encounterId: encounter.id,
                patientId: encounter.patientId,
                authorId: principal.id,
                lines: current.lines,
                idempotencyReference: key,
              })
            ).medicationRequestIds
          : (current.medicationRequestIds ?? []);
      const signed = await repository.signDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        actorId: principal.id,
        idempotencyKey: key,
        sign,
        medicationRequestIds,
        correlationId: request.id,
      });
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "PRESCRIPTION_SIGN",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        ...(medicationRequestIds[0]
          ? { resourceId: medicationRequestIds[0] }
          : {}),
        idempotencyKey: key,
        operationId,
      });

      if (options.todayTaskProjectionRepository) {
        await tryProjectRxUnsigned({
          repository: options.todayTaskProjectionRepository,
          context,
          prescription: {
            id: signed.id,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            status: signed.status,
          },
          ...(options.now ? { now: options.now() } : {}),
        });
        await tryProjectDispensePending({
          repository: options.todayTaskProjectionRepository,
          context,
          dispense: {
            id: `dispense-${signed.id}`,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            status: "PENDING",
          },
          ...(options.now ? { now: options.now() } : {}),
        });
      }

      return {
        data: { prescription: signed, replayed },
        correlationId: request.id,
      };
    } catch (error) {
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "PRESCRIPTION_SIGN",
        outcome: "FAILED",
        failureCode: failureCodeOf(error),
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        idempotencyKey: key,
        operationId,
      });
      throw error;
    }
  });

  app.post(
    "/v1/encounters/:encounterId/prescription-draft/decline",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const repository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "PRESCRIPTION_IDENTITY_UNCONFIGURED",
        "处方身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
        "处方授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.PRESCRIPTION_DRAFT_DECLINE,
        context,
      );
      const { audit, operationKey } = requireClinicalAudit(options);
      const actor = auditActor(principal, context);
      const key = idempotencyKey(request);
      const decline = prescriptionDeclineInputSchema.parse(request.body);
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const operationId = auditOperationId(operationKey, {
        action: "PRESCRIPTION_DECLINE",
        context,
        patientId: encounter.patientId,
        uniquePart: key,
      });
      await appendAuditOrThrow(audit, {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "PRESCRIPTION_DECLINE",
        outcome: "ATTEMPTED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        idempotencyKey: key,
        operationId,
      });
      try {
        const declined = await repository.declineDraft({
          context,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          actorId: principal.id,
          idempotencyKey: key,
          decline,
          correlationId: request.id,
        });
        await appendAuditOrThrow(audit, {
          ...context,
          ...actor,
          correlationId: request.id,
          action: "PRESCRIPTION_DECLINE",
          outcome: "SUCCEEDED",
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationRequest",
          idempotencyKey: key,
          operationId,
        });

        if (options.todayTaskProjectionRepository) {
          await tryProjectRxUnsigned({
            repository: options.todayTaskProjectionRepository,
            context,
            prescription: {
              id: declined.id,
              encounterId: encounter.id,
              patientId: encounter.patientId,
              status: "CANCELLED",
            },
            ...(options.now ? { now: options.now() } : {}),
          });
        }

        return { data: { prescription: declined }, correlationId: request.id };
      } catch (error) {
        await appendAuditOrThrow(audit, {
          ...context,
          ...actor,
          correlationId: request.id,
          action: "PRESCRIPTION_DECLINE",
          outcome: "FAILED",
          failureCode: failureCodeOf(error),
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationRequest",
          idempotencyKey: key,
          operationId,
        });
        throw error;
      }
    },
  );

  async function loadSignedPrintDocument(
    request: FastifyRequest,
    mode: PrescriptionPrintMode = "standard",
  ) {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
      "处方草稿工作流尚未配置。",
    );
    const resolver = requireConfigured(
      options.principalResolver,
      "PRESCRIPTION_IDENTITY_UNCONFIGURED",
      "处方身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "PRESCRIPTION_AUTHORIZATION_UNCONFIGURED",
      "处方授权服务尚未配置。",
    );
    const clinicProfileReadPort = requireConfigured(
      options.clinicProfileReadPort,
      "PRESCRIPTION_PRINT_CLINIC_IDENTITY_UNCONFIGURED",
      "诊所打印身份尚未配置，不能打印正式处方。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.FORMAL_PRESCRIPTION_PRINT,
      context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const workspace = await gateway.getDoctorWorkspace(context, encounter.id);
    const clinicProfile = await clinicProfileReadPort.read(context);
    const draft = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    if (!draft) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    try {
      const document = assembleFormalPrescriptionPrintOrThrow({
        draft,
        clinic: {
          displayName: clinicProfile.profile?.displayName ?? "",
          ...(clinicProfile.profile?.addressText
            ? { addressText: clinicProfile.profile.addressText }
            : {}),
          ...(clinicProfile.profile?.phone
            ? { phone: clinicProfile.profile.phone }
            : {}),
          ...(clinicProfile.profile?.timezone
            ? { timezone: clinicProfile.profile.timezone }
            : {}),
        },
        patient: workspace.patient,
      });
      return {
        context,
        actor,
        audit,
        operationKey,
        encounter,
        document,
        html: renderFormalPrescriptionPrintHtml(document, { mode }),
      };
    } catch (error) {
      if (error instanceof PrescriptionPrintDeniedError) {
        throw new AppError(409, error.code, error.message, false);
      }
      throw error;
    }
  }

  app.get("/v1/encounters/:encounterId/prescription-print", async (request) => {
    const { mode } = z
      .strictObject({
        mode: z.enum(prescriptionPrintModes).default("standard"),
      })
      .parse(request.query ?? {});
    const loaded = await loadSignedPrintDocument(request, mode);
    await appendAuditOrThrow(
      loaded.audit,
      {
        ...loaded.context,
        ...loaded.actor,
        correlationId: request.id,
        action: "PRESCRIPTION_PRINT_PREVIEW",
        outcome: "SUCCEEDED",
        protectedSnapshotHash: createHash("sha256")
          .update(
            JSON.stringify({ contentHash: loaded.document.contentHash, mode }),
          )
          .digest("hex"),
        patientId: loaded.encounter.patientId,
        encounterId: loaded.encounter.id,
        resourceType: "MedicationRequest",
        ...(loaded.document.medicationRequestIds[0]
          ? { resourceId: loaded.document.medicationRequestIds[0] }
          : {}),
      },
      "处方打印审计写入失败，未返回打印件。",
    );
    return {
      data: {
        document: loaded.document,
        html: loaded.html,
        mode,
        uiCopy: prescriptionPrintCopy,
      },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/encounters/:encounterId/prescription-print",
    async (request) => {
      const { mode } = z
        .strictObject({
          mode: z.enum(prescriptionPrintModes).default("standard"),
        })
        .parse(request.body ?? {});
      const loaded = await loadSignedPrintDocument(request, mode);
      const key = idempotencyKey(request);
      const operationId = auditOperationId(loaded.operationKey, {
        action: "PRESCRIPTION_PRINT",
        context: loaded.context,
        patientId: loaded.encounter.patientId,
        uniquePart: key,
      });
      await appendAuditOrThrow(
        loaded.audit,
        {
          ...loaded.context,
          ...loaded.actor,
          correlationId: request.id,
          action: "PRESCRIPTION_PRINT",
          outcome: "ATTEMPTED",
          protectedSnapshotHash: createHash("sha256")
            .update(
              JSON.stringify({
                contentHash: loaded.document.contentHash,
                mode,
              }),
            )
            .digest("hex"),
          patientId: loaded.encounter.patientId,
          encounterId: loaded.encounter.id,
          resourceType: "MedicationRequest",
          idempotencyKey: key,
          operationId,
        },
        "处方打印审计写入失败，未返回打印件。",
      );
      try {
        await appendAuditOrThrow(
          loaded.audit,
          {
            ...loaded.context,
            ...loaded.actor,
            correlationId: request.id,
            action: "PRESCRIPTION_PRINT",
            outcome: "SUCCEEDED",
            protectedSnapshotHash: createHash("sha256")
              .update(
                JSON.stringify({
                  contentHash: loaded.document.contentHash,
                  mode,
                }),
              )
              .digest("hex"),
            patientId: loaded.encounter.patientId,
            encounterId: loaded.encounter.id,
            resourceType: "MedicationRequest",
            ...(loaded.document.medicationRequestIds[0]
              ? { resourceId: loaded.document.medicationRequestIds[0] }
              : {}),
            idempotencyKey: key,
            operationId,
          },
          "处方打印审计写入失败，未返回打印件。",
        );
        return {
          data: {
            document: loaded.document,
            html: loaded.html,
            mode,
            uiCopy: prescriptionPrintCopy,
          },
          correlationId: request.id,
        };
      } catch (error) {
        await appendAuditOrThrow(
          loaded.audit,
          {
            ...loaded.context,
            ...loaded.actor,
            correlationId: request.id,
            action: "PRESCRIPTION_PRINT",
            outcome: "FAILED",
            failureCode: failureCodeOf(error),
            patientId: loaded.encounter.patientId,
            encounterId: loaded.encounter.id,
            resourceType: "MedicationRequest",
            idempotencyKey: key,
            operationId,
          },
          "处方打印审计写入失败，未返回打印件。",
        );
        throw error;
      }
    },
  );
}
