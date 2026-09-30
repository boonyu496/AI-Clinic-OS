import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { SqlTransactionCommitUnknownError } from "../database/encounter-note-repository.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  latchStopWriteSchema,
  recordPaperReconciliationSchema,
  releaseStopWriteSchema,
  resolveDiscrepancySchema,
  signOffReconciliationSchema,
  StopWriteRuleError,
  transitionReadOnlySchema,
  type PaperReconciliationRecord,
  type StopWriteActor,
} from "../domain/stop-write-latch.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type {
  StopWriteAuditAction,
  StopWriteAuditRepository,
} from "../ports/stop-write-audit-repository.js";
import type {
  AuthoritativeReconciliationVerifier,
  StopWriteLatchRepository,
} from "../ports/stop-write-latch-repository.js";

export interface StopWriteRouteOptions {
  stopWriteLatchRepository?: StopWriteLatchRepository;
  stopWriteAuditRepository?: StopWriteAuditRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  authoritativeVerifier?: AuthoritativeReconciliationVerifier;
  now?: () => Date;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest): ResourceScope {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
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

function actorRoleOf(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): string {
  return (
    principal.roleAssignments.find(
      (item) =>
        item.active &&
        item.tenantId === context.tenantId &&
        item.clinicId === context.clinicId,
    )?.role ?? "UNKNOWN"
  );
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
      "STOP_WRITE_ACCESS_FORBIDDEN",
      actorRoleOf(principal, resourceScope) === "UNKNOWN"
        ? "AI 或未授权系统主体禁止操作停写与对账管理通道。"
        : "当前角色缺乏该停写/纸质对账操作的权限。",
      false,
    );
  }
}

function mapStopWriteError(error: unknown): never {
  if (error instanceof SqlTransactionCommitUnknownError) {
    throw new AppError(
      503,
      "STOP_WRITE_OUTCOME_UNKNOWN",
      "停写事务提交回执不明；保留原操作标识并只读核对状态与审计，禁止新键盲重试。",
      false,
    );
  }
  if (error instanceof z.ZodError) {
    throw new AppError(
      400,
      "VALIDATION_FAILED",
      error.issues.map((i) => i.message).join("; "),
      false,
    );
  }
  if (error instanceof StopWriteRuleError) {
    throw new AppError(error.statusCode, error.code, error.message, false);
  }
  if (
    error instanceof Error &&
    error.message === "STOP_WRITE_TRANSACTION_UNCONFIGURED"
  ) {
    throw new AppError(
      503,
      "STOP_WRITE_TRANSACTION_UNCONFIGURED",
      "停写事务不可用，操作已安全阻断。",
      false,
    );
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  ) {
    throw new AppError(
      409,
      "DUPLICATE_PAPER_SERIAL_NO",
      "同一诊所内纸质单据编号已存在。",
      false,
    );
  }
  throw error;
}

async function appendAuditOrThrow(
  audit: StopWriteAuditRepository | undefined,
  entry: {
    tenantId: string;
    clinicId: string;
    action: StopWriteAuditAction;
    actor: StopWriteActor;
    correlationId: string;
    details?: Record<string, unknown>;
    occurredAt: string;
  },
): Promise<void> {
  if (!audit) {
    throw new AppError(
      503,
      "STOP_WRITE_AUDIT_UNCONFIGURED",
      "未配置停写审计仓储，根据安全规范立即 Fail-Closed。",
      true,
    );
  }
  try {
    await audit.append({
      tenantId: entry.tenantId,
      clinicId: entry.clinicId,
      action: entry.action,
      actorId: entry.actor.id,
      actorRole: entry.actor.role,
      actorName: entry.actor.name,
      correlationId: entry.correlationId,
      ...(entry.details !== undefined ? { details: entry.details } : {}),
      occurredAt: entry.occurredAt,
    });
  } catch {
    throw new AppError(
      503,
      "STOP_WRITE_AUDIT_FAILED",
      "停写机制与纸质对账审计持久化失败，根据安全规范立即 Fail-Closed。",
      true,
    );
  }
}

async function withRequiredAudit<T>(
  scope: ResourceScope,
  repository: StopWriteLatchRepository,
  audit: StopWriteAuditRepository | undefined,
  work: (
    repository: StopWriteLatchRepository,
    audit: StopWriteAuditRepository,
  ) => Promise<T>,
): Promise<T> {
  const configuredAudit = requireConfigured(
    audit,
    "STOP_WRITE_AUDIT_UNCONFIGURED",
    "未配置停写审计仓储，根据安全规范立即 Fail-Closed。",
  );
  return repository.withAuditedTransaction(scope, configuredAudit, work);
}

async function requireCurrentAuthorityReadback(
  scope: ResourceScope,
  records: readonly PaperReconciliationRecord[],
  verifier: AuthoritativeReconciliationVerifier | undefined,
): Promise<void> {
  if (!verifier) {
    throw new AppError(
      503,
      "PAPER_AUTHORITY_UNCONFIGURED",
      "正式逐单核对器未配置，对账保持开放。",
      false,
    );
  }
  for (const record of records) {
    const result =
      record.status === "MATCHED"
        ? await verifier.verify({
            scope,
            paperDocType: record.paperDocType,
            electronicReferenceId: record.electronicReferenceId,
            patientIdentifier: record.patientIdentifier,
            businessDetails: record.businessDetails,
          })
        : record.status === "RESOLVED" &&
            record.dispositionAction &&
            verifier.verifyResolution
          ? await verifier.verifyResolution({
              scope,
              record,
              resolutionActorId: record.resolvedBy?.id,
              dispositionAction: record.dispositionAction,
              resolutionNote: record.resolutionNote,
              correctionReferenceId: record.correctionReferenceId,
              adjudicationReason: record.adjudicationReason,
            })
          : undefined;
    const accepted =
      result && ("matched" in result ? result.matched : result.verified);
    if (
      !accepted ||
      !result.officialReceiptId ||
      result.officialReceiptId !== record.officialReceiptId
    ) {
      throw new AppError(
        422,
        "PAPER_AUTHORITY_READBACK_REQUIRED",
        "纸单缺少当前正式事实核对或处置回执，禁止会签及解除停写。",
        false,
      );
    }
  }
}

async function resolveAuthorized(
  request: FastifyRequest,
  options: StopWriteRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  repository: StopWriteLatchRepository;
  principal: AuthenticatedPrincipal;
  actor: StopWriteActor;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "STOP_WRITE_IDENTITY_UNCONFIGURED",
    "未配置身份认证解析器，禁止操作停写与对账管理通道。",
  );
  const repository = requireConfigured(
    options.stopWriteLatchRepository,
    "STOP_WRITE_UNCONFIGURED",
    "未配置停写状态机存储器，业务功能不可用。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "STOP_WRITE_AUTHORIZATION_UNCONFIGURED",
    "未配置权限鉴权服务，禁止操作停写与对账管理通道。",
  );

  const principal = await principalResolver.resolve(request);
  if (!principal) {
    throw new AppError(
      401,
      "UNAUTHENTICATED",
      "请求未包含有效认证凭据，禁止访问停写通道。",
      false,
    );
  }

  requireAllowed(authorizationService, principal, action, context);

  const role = actorRoleOf(principal, context);
  const actor: StopWriteActor = {
    id: principal.id,
    role: role as StopWriteActor["role"],
    name: principal.displayName ?? "管理员/医生",
  };

  return { context, repository, principal, actor };
}

export function registerStopWriteRoutes(
  app: FastifyInstance,
  options: StopWriteRouteOptions = {},
): void {
  const nowFn = options.now ?? (() => new Date());

  // 1. 触发停写熔断 (ACTIVE -> STOP_WRITE)
  app.post("/v1/ops/stop-write/latch", async (request, reply) => {
    const { context, repository, actor } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.STOP_WRITE_LATCH,
    );

    const body = latchStopWriteSchema.parse(request.body);
    const nowIso = nowFn().toISOString();

    try {
      const state = await withRequiredAudit(
        context,
        repository,
        options.stopWriteAuditRepository,
        async (transaction, audit) => {
          const state = await transaction.latch(
            context,
            actor,
            body.reason,
            nowIso,
          );
          await appendAuditOrThrow(audit, {
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            action: "STOP_WRITE_LATCHED",
            actor,
            correlationId: request.id,
            details: { reason: body.reason },
            occurredAt: nowIso,
          });
          return state;
        },
      );

      return reply.status(200).send({
        success: true,
        message:
          "系统已成功切入 RB-STOP-WRITE 停写熔断状态，全业务写入已锁定。",
        state,
      });
    } catch (error) {
      mapStopWriteError(error);
    }
  });

  // 2. 切换至只读对账模式 (STOP_WRITE -> READ_ONLY)
  app.post(
    "/v1/ops/stop-write/transition-to-read-only",
    async (request, reply) => {
      const { context, repository, actor } = await resolveAuthorized(
        request,
        options,
        authorizationActionIds.STOP_WRITE_READ_ONLY_TRANSITION,
      );

      const body = transitionReadOnlySchema.parse(request.body ?? {});
      const nowIso = nowFn().toISOString();

      try {
        const state = await withRequiredAudit(
          context,
          repository,
          options.stopWriteAuditRepository,
          async (transaction, audit) => {
            const state = await transaction.transitionToReadOnly(
              context,
              actor,
              body.note,
              nowIso,
            );
            await appendAuditOrThrow(audit, {
              tenantId: context.tenantId,
              clinicId: context.clinicId,
              action: "STOP_WRITE_TRANSITIONED_TO_READ_ONLY",
              actor,
              correlationId: request.id,
              details: { note: body.note },
              occurredAt: nowIso,
            });
            return state;
          },
        );

        return reply.status(200).send({
          success: true,
          message: "系统已转入 READ_ONLY 恢复对账模式，现可录入纸质对账单。",
          state,
        });
      } catch (error) {
        mapStopWriteError(error);
      }
    },
  );

  // 3. 解除停写锁定恢复正常运转 (READ_ONLY -> ACTIVE)
  app.post("/v1/ops/stop-write/release", async (request, reply) => {
    const { context, repository, actor } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.STOP_WRITE_RELEASE,
    );

    const body = releaseStopWriteSchema.parse(request.body);
    const nowIso = nowFn().toISOString();

    // Pre-release validation
    const records = await repository.listPaperReconciliationRecords(context);
    if (records.length === 0) {
      throw new AppError(
        422,
        "RECONCILIATION_NO_RECORDS",
        "当前没有录入任何纸质单据，不能解除停写锁定；须核实并完成对账后方可恢复常规写入。",
        false,
      );
    }
    const unresolved = records.filter(
      (r) => r.status === "DISCREPANCY_FLAGGED",
    );
    if (unresolved.length > 0) {
      throw new AppError(
        422,
        "UNRESOLVED_DISCREPANCIES",
        `存在 ${unresolved.length} 条未解决的账目/病历差异（DISCREPANCY_FLAGGED），禁止解除锁定。`,
        false,
      );
    }

    await requireCurrentAuthorityReadback(
      context,
      records,
      options.authoritativeVerifier,
    );

    try {
      const state = await withRequiredAudit(
        context,
        repository,
        options.stopWriteAuditRepository,
        async (transaction, audit) => {
          const state = await transaction.release(
            context,
            actor,
            body.releaseNote,
            nowIso,
          );
          await appendAuditOrThrow(audit, {
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            action: "STOP_WRITE_RELEASED",
            actor,
            correlationId: request.id,
            details: { releaseNote: body.releaseNote },
            occurredAt: nowIso,
          });
          return state;
        },
      );

      return reply.status(200).send({
        success: true,
        message: "已成功解除停写锁定，系统恢复常规 ACTIVE 运转。",
        state,
      });
    } catch (error) {
      mapStopWriteError(error);
    }
  });

  // 4. 查询停写状态
  app.get("/v1/ops/stop-write/status", async (request, reply) => {
    const { context, repository } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.STOP_WRITE_STATUS_READ,
    );

    const state = await repository.getState(context);
    return reply.status(200).send({ state });
  });

  // 5. 录入纸质单据对账条目
  app.post("/v1/ops/paper-reconciliation/records", async (request, reply) => {
    const { context, repository, actor } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PAPER_RECONCILIATION_WRITE,
    );

    try {
      if (
        request.body &&
        typeof request.body === "object" &&
        "status" in request.body &&
        request.body.status === "RESOLVED"
      ) {
        throw new AppError(
          422,
          "CALLER_CANNOT_RESOLVE",
          "调用方不能自行标记纸质差异为已解决。",
          false,
        );
      }
      const body = recordPaperReconciliationSchema.parse(request.body);
      const nowIso = nowFn().toISOString();

      const existing = await repository.listPaperReconciliationRecords(context);
      if (
        existing.some(
          (r) =>
            r.paperDocType === body.paperDocType &&
            r.paperSerialNo === body.paperSerialNo,
        )
      ) {
        throw new AppError(
          409,
          "DUPLICATE_PAPER_SERIAL_NO",
          `纸质单据编号 ${body.paperSerialNo} 已存在，不可重复录入。`,
          false,
        );
      }

      let finalStatus: "MATCHED" | "DISCREPANCY_FLAGGED" =
        "DISCREPANCY_FLAGGED";
      let discrepancyNote = body.discrepancyNote ?? "尚未完成权威逐单核对";
      let officialReceiptId: string | undefined;

      if (body.status === "MATCHED") {
        if (options.authoritativeVerifier) {
          const verified = await options.authoritativeVerifier.verify({
            scope: context,
            paperDocType: body.paperDocType,
            electronicReferenceId: body.electronicReferenceId,
            patientIdentifier: body.patientIdentifier,
            businessDetails: body.businessDetails,
          });
          if (verified.matched && verified.officialReceiptId?.trim()) {
            finalStatus = "MATCHED";
            officialReceiptId = verified.officialReceiptId.trim();
            discrepancyNote = "";
          } else {
            discrepancyNote = `AUTHORITATIVE_MATCH_UNVERIFIED: ${verified.discrepancyNote ?? "权威记录未匹配或缺少核对回执"}`;
          }
        } else {
          discrepancyNote =
            "AUTHORITATIVE_VERIFIER_UNAVAILABLE: 权威只读核对器未装配，保持待核对差异";
        }
      }

      const record = await withRequiredAudit(
        context,
        repository,
        options.stopWriteAuditRepository,
        async (transaction, audit) => {
          const record = await transaction.recordPaperReconciliation({
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            paperDocType: body.paperDocType,
            paperSerialNo: body.paperSerialNo,
            electronicReferenceId: body.electronicReferenceId,
            patientIdentifier: body.patientIdentifier,
            businessDetails: body.businessDetails,
            status: finalStatus,
            ...(officialReceiptId ? { officialReceiptId } : {}),
            ...(discrepancyNote ? { discrepancyNote } : {}),
            reconciledBy: actor,
            reconciledAt: nowIso,
          });
          await appendAuditOrThrow(audit, {
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            action: "PAPER_RECONCILIATION_RECORDED",
            actor,
            correlationId: request.id,
            details: {
              recordId: record.id,
              paperDocType: record.paperDocType,
              paperSerialNo: record.paperSerialNo,
              electronicReferenceId: record.electronicReferenceId,
              status: record.status,
              officialReceiptId: record.officialReceiptId,
            },
            occurredAt: nowIso,
          });
          return record;
        },
      );

      return reply.status(201).send({ success: true, record });
    } catch (error) {
      mapStopWriteError(error);
    }
  });

  // 6. 处置纸质单据差异 (DISCREPANCY_FLAGGED -> RESOLVED)
  app.post(
    "/v1/ops/paper-reconciliation/records/:id/resolve",
    async (request, reply) => {
      const { context, repository, principal, actor } = await resolveAuthorized(
        request,
        options,
        authorizationActionIds.PAPER_RECONCILIATION_WRITE,
      );

      const { id } = request.params as { id: string };

      try {
        const body = resolveDiscrepancySchema.parse(request.body);
        const nowIso = nowFn().toISOString();
        const existing = (
          await repository.listPaperReconciliationRecords(context)
        ).find((record) => record.id === id);
        if (!existing) {
          throw new StopWriteRuleError(
            "RECONCILIATION_RECORD_NOT_FOUND",
            "未找到指定对账记录。",
            404,
          );
        }
        requireAllowed(
          options.authorizationService!,
          principal,
          authorizationActionIds.PAPER_RECONCILIATION_SIGNOFF,
          context,
        );
        const verifyResolution =
          options.authoritativeVerifier?.verifyResolution;
        if (!verifyResolution) {
          throw new AppError(
            503,
            "AUTHORITATIVE_RESOLUTION_UNCONFIGURED",
            "未装配正式事实与回执核对器，差异保持开放。",
            false,
          );
        }
        const verified = await verifyResolution({
          scope: context,
          record: existing,
          resolutionActorId: actor.id,
          dispositionAction: body.dispositionAction,
          resolutionNote: body.resolutionNote,
          correctionReferenceId: body.correctionReferenceId,
          adjudicationReason: body.adjudicationReason,
        });
        if (!verified.verified || !verified.officialReceiptId?.trim()) {
          throw new AppError(
            422,
            "OFFICIAL_RECEIPT_REQUIRED",
            `正式系统回执未核实，差异保持开放。${verified.reason ? ` 原因：${verified.reason}` : ""}`,
            false,
          );
        }
        const officialReceiptId = verified.officialReceiptId.trim();
        const record = await withRequiredAudit(
          context,
          repository,
          options.stopWriteAuditRepository,
          async (transaction, audit) => {
            const record = await transaction.resolveDiscrepancy(context, {
              recordId: id,
              dispositionAction: body.dispositionAction,
              resolutionNote: body.resolutionNote,
              officialReceiptId,
              correctionReferenceId: body.correctionReferenceId,
              adjudicationReason: body.adjudicationReason,
              resolvedBy: actor,
            });
            await appendAuditOrThrow(audit, {
              tenantId: context.tenantId,
              clinicId: context.clinicId,
              action: "PAPER_RECONCILIATION_RESOLVED",
              actor,
              correlationId: request.id,
              details: {
                recordId: record.id,
                dispositionAction: body.dispositionAction,
                resolutionNote: body.resolutionNote,
                officialReceiptId,
              },
              occurredAt: nowIso,
            });
            return record;
          },
        );

        return reply.status(200).send({
          success: true,
          message: "纸质单据差异已成功处置，并作为审计证据归档。",
          record,
        });
      } catch (error) {
        if (
          (error instanceof StopWriteRuleError &&
            (error.code === "RECORD_NOT_FOUND" ||
              error.code === "RECONCILIATION_RECORD_NOT_FOUND")) ||
          (error instanceof AppError &&
            (error.code === "RECORD_NOT_FOUND" ||
              error.code === "RECONCILIATION_RECORD_NOT_FOUND")) ||
          (error instanceof Error &&
            (error.message.startsWith("RECONCILIATION_RECORD_NOT_FOUND") ||
              error.message.includes("RECORD_NOT_FOUND")))
        ) {
          throw new AppError(
            404,
            "RECONCILIATION_RECORD_NOT_FOUND",
            `对账记录 ${id} 不存在。`,
            false,
          );
        }
        mapStopWriteError(error);
      }
    },
  );

  // 7. 查询纸质单据对账记录明细
  app.get("/v1/ops/paper-reconciliation/records", async (request, reply) => {
    const { context, repository } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PAPER_RECONCILIATION_READ,
    );

    const records = await repository.listPaperReconciliationRecords(context);
    return reply.status(200).send({ records });
  });

  // 7. 查询纸质单据对账汇总与会签状态
  app.get("/v1/ops/paper-reconciliation/summary", async (request, reply) => {
    const { context, repository } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PAPER_RECONCILIATION_READ,
    );

    const summary = await repository.getReconciliationSummary(context);
    if (!summary.canReleaseLatch) return reply.status(200).send({ summary });
    const records = await repository.listPaperReconciliationRecords(context);
    try {
      await requireCurrentAuthorityReadback(
        context,
        records,
        options.authoritativeVerifier,
      );
      return reply.status(200).send({ summary });
    } catch {
      return reply.status(200).send({
        summary: { ...summary, canReleaseLatch: false },
      });
    }
  });

  // 8. 医生会签确认纸质对账总单
  app.post("/v1/ops/paper-reconciliation/sign-off", async (request, reply) => {
    const { context, repository, principal, actor } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.PAPER_RECONCILIATION_SIGNOFF,
    );

    const body = signOffReconciliationSchema.parse(request.body);
    const nowIso = nowFn().toISOString();

    const records = await repository.listPaperReconciliationRecords(context);
    if (records.length === 0) {
      throw new AppError(
        422,
        "RECONCILIATION_NO_RECORDS",
        "当前没有录入任何纸质单据，不能执行对账会签；若无纸质单据，须明确核实或录入事故期间登记事实。",
        false,
      );
    }
    const unresolved = records.filter(
      (r) => r.status === "DISCREPANCY_FLAGGED",
    );
    if (unresolved.length > 0) {
      throw new AppError(
        422,
        "UNRESOLVED_DISCREPANCIES",
        `存在 ${unresolved.length} 条未解决的账目/病历差异（DISCREPANCY_FLAGGED），禁止会签通过。须核对并修正为 RESOLVED 或 MATCHED。`,
        false,
      );
    }

    await requireCurrentAuthorityReadback(
      context,
      records,
      options.authoritativeVerifier,
    );

    try {
      const summary = await withRequiredAudit(
        context,
        repository,
        options.stopWriteAuditRepository,
        async (transaction, audit) => {
          const summary = await transaction.signOffReconciliation(
            context,
            {
              id: principal.id,
              name: principal.displayName ?? "主诊医生",
            },
            body.signOffNote,
            nowIso,
          );
          await appendAuditOrThrow(audit, {
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            action: "PAPER_RECONCILIATION_SIGNED_OFF",
            actor,
            correlationId: request.id,
            details: {
              totalRecords: summary.totalRecords,
              summaryHash: summary.signOff?.summaryHash,
              signOffNote: body.signOffNote,
            },
            occurredAt: nowIso,
          });
          return summary;
        },
      );

      return reply.status(200).send({
        success: true,
        message: "主诊医生已成功签署纸质单据对账总单，允许解除停写锁定。",
        summary,
      });
    } catch (error) {
      mapStopWriteError(error);
    }
  });
}
