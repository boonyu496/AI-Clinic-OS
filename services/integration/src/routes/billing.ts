import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  billingChargeCreateSchema,
  billingChargeVoidSchema,
  billingCopy,
  billingExpenseCreateSchema,
  billingExpenseQuerySchema,
  billingExpenseVoidSchema,
  billingOpeningReceivableImportSchema,
  billingPaymentCreateSchema,
  billingRefundCreateSchema,
  BillingRuleError,
  dailySummaryQuerySchema,
  serviceItemSearchSchema,
} from "../domain/billing.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type {
  BillingAuditAction,
  BillingAuditRepository,
} from "../ports/billing-audit-repository.js";
import type {
  BillingOperationContext,
  BillingProvider,
} from "../ports/billing-provider.js";
import {
  ErpNextBillingWriteError,
  type ErpNextBillingWriteErrorCode,
} from "../ports/erpnext-billing-writer.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";
import { tryProjectChargePending } from "../application/today-task-projection.js";

export interface BillingRouteOptions {
  billingProvider?: BillingProvider;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  billingAuditRepository?: BillingAuditRepository;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
  now?: () => Date;
}

async function projectBillingCharge(
  options: BillingRouteOptions,
  context: ResourceScope,
  charge: {
    id: string;
    encounterId?: string | undefined;
    patientId?: string | undefined;
    status: string;
    outstandingMinor: number;
  },
): Promise<void> {
  if (
    !options.todayTaskProjectionRepository ||
    !charge.encounterId ||
    !charge.patientId
  ) {
    return;
  }
  await tryProjectChargePending({
    repository: options.todayTaskProjectionRepository,
    context,
    charge: {
      id: charge.id,
      encounterId: charge.encounterId,
      patientId: charge.patientId,
      status: charge.status,
      outstandingMinor: charge.outstandingMinor,
    },
    ...(options.now ? { now: options.now() } : {}),
  });
}

const billingChargeIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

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
      "BILLING_ACCESS_FORBIDDEN",
      actorRoleOf(principal, resourceScope) === "UNKNOWN"
        ? billingCopy.aiCannotBill
        : "无权访问当前诊所的经营收费信息。",
      false,
    );
  }
}

function billingChargeId(request: FastifyRequest): string {
  return billingChargeIdSchema.parse(
    (request.params as { chargeId?: unknown }).chargeId,
  );
}

function encounterId(request: FastifyRequest): string {
  return billingChargeIdSchema.parse(
    (request.params as { encounterId?: unknown }).encounterId,
  );
}

function billingExpenseId(request: FastifyRequest): string {
  return billingChargeIdSchema.parse(
    (request.params as { expenseId?: unknown }).expenseId,
  );
}

function writeContext(
  request: FastifyRequest,
  context: ResourceScope,
): BillingOperationContext {
  const idempotencyKey = idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
  return {
    ...context,
    correlationId: request.id,
    sourceOperationId: `billing:${request.id}`,
    idempotencyKey,
  };
}

/**
 * writer 层错误码 → 面向操作员的中文说明（VR-029303 修复 #3）。
 * 均为确定性"未写入"（INVALID_RESPONSE 除外：ERP 返回异常，结果未决）。
 */
function erpWriteErrorMessage(code: ErpNextBillingWriteErrorCode): string {
  switch (code) {
    case "ERPNEXT_BILLING_WRITE_UNAVAILABLE":
      return "ERP 经营写入暂不可用（科目或服务未配置），未写入任何凭证。";
    case "ERPNEXT_BILLING_WRITE_UNAUTHORIZED":
      return "ERP 经营写入鉴权失败，请检查 API 凭证配置，未写入任何凭证。";
    case "ERPNEXT_BILLING_WRITE_INVALID_INPUT":
      return "ERP 经营写入请求参数无效，未写入任何凭证。";
    case "ERPNEXT_BILLING_WRITE_INVALID_RESPONSE":
      return "ERP 经营写入返回异常，写入结果未决；请保留原幂等键只读核对，不得换键重试。";
  }
}

function mapBillingError(error: unknown): never {
  if (error instanceof BillingRuleError) {
    throw new AppError(error.httpStatus, error.code, error.message, false);
  }
  // VR-029303 修复 #3：writer 层错误必须在 HTTP 边界转为 503 + 原 code，
  // 不得落入全局处理器变成 500（否则前端会把确定性配置错误误判为"结果未决"锁板）。
  if (error instanceof ErpNextBillingWriteError) {
    throw new AppError(
      503,
      error.code,
      erpWriteErrorMessage(error.code),
      error.retryable,
    );
  }
  throw error;
}

async function appendAuditOrThrow(
  audit: BillingAuditRepository,
  input: Parameters<BillingAuditRepository["append"]>[0],
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "BILLING_AUDIT_FAILED",
      "收费审计写入失败，经营动作未完成。",
      true,
    );
  }
}

async function resolveAuthorized(
  request: FastifyRequest,
  options: BillingRouteOptions,
  action: AuthorizationAction,
): Promise<{
  context: ResourceScope;
  provider: BillingProvider;
  principal: AuthenticatedPrincipal;
}> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "BILLING_IDENTITY_UNCONFIGURED",
    "经营收费身份校验尚未配置，系统不会访问经营收费来源。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "BILLING_AUTHORIZATION_UNCONFIGURED",
    "经营收费授权服务尚未配置，系统不会访问经营收费来源。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const provider = requireConfigured(
    options.billingProvider,
    "BILLING_PROVIDER_UNCONFIGURED",
    "经营收费来源尚未配置。",
  );
  return { context, provider, principal };
}

function requireAudit(options: BillingRouteOptions): BillingAuditRepository {
  return requireConfigured(
    options.billingAuditRepository,
    "BILLING_AUDIT_UNCONFIGURED",
    "收费审计尚未配置，系统不会完成收费、付款、作废、退款或日结。",
  );
}

async function withAuditedWrite<T>(
  options: BillingRouteOptions,
  request: FastifyRequest,
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
  action: BillingAuditAction,
  chargeId: string | undefined,
  work: () => Promise<T>,
  expenseId?: string,
): Promise<T> {
  const audit = requireAudit(options);
  const base = {
    tenantId: context.tenantId,
    clinicId: context.clinicId,
    actorId: principal.id,
    actorRole: actorRoleOf(principal, context),
    correlationId: request.id,
    action,
    ...(chargeId ? { chargeId } : {}),
    ...(expenseId ? { expenseId } : {}),
    operationId: `billing:${action}:${request.id}`,
  };
  await appendAuditOrThrow(audit, { ...base, outcome: "ATTEMPTED" });
  let result: T;
  try {
    result = await work();
  } catch (error) {
    const failureCode =
      error instanceof BillingRuleError
        ? error.code
        : error instanceof AppError
          ? error.code
          : error instanceof ErpNextBillingWriteError
            ? error.code
            : "INTERNAL_ERROR";
    try {
      await audit.append({ ...base, outcome: "FAILED", failureCode });
    } catch {
      /* 失败审计本身不可用时仍返回原始业务错误或审计失败 */
    }
    mapBillingError(error);
  }

  try {
    await appendAuditOrThrow(audit, { ...base, outcome: "SUCCEEDED" });
  } catch {
    // The business write may have reached ERPNext. An HTTP 503 cannot undo it.
    throw new AppError(
      503,
      "BILLING_WRITE_OUTCOME_UNKNOWN",
      "经营写入结果未决；保留原幂等键，仅用原键核对，不得换键重试。",
      false,
    );
  }
  return result;
}

export function registerBillingRoutes(
  app: FastifyInstance,
  options: BillingRouteOptions,
): void {
  app.get("/v1/billing/service-items", async (request) => {
    const { context, provider } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_SERVICE_ITEM_READ,
    );
    const search = serviceItemSearchSchema.parse(request.query);
    const serviceItems = await provider.searchServiceItems(context, search);
    return { data: { serviceItems }, correlationId: request.id };
  });

  app.post("/v1/billing/charges", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_CREATE,
    );
    const input = billingChargeCreateSchema.parse(request.body);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_CHARGE_CREATE",
      undefined,
      () => provider.createCharge(writeContext(request, context), input),
    );
    await projectBillingCharge(options, context, charge);
    return { data: { charge }, correlationId: request.id };
  });

  app.get("/v1/billing/charges/:chargeId", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_READ,
    );
    const chargeId = billingChargeId(request);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_CHARGE_READ",
      chargeId,
      async () => {
        const found = await provider.getCharge(context, chargeId);
        if (!found) {
          throw new AppError(
            404,
            "BILLING_CHARGE_NOT_FOUND",
            "当前诊所未找到该收费记录。",
            false,
          );
        }
        return found;
      },
    );
    return { data: { charge }, correlationId: request.id };
  });

  app.get("/v1/encounters/:encounterId/billing-status", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_READ,
    );
    const currentEncounterId = encounterId(request);
    const status = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_CHARGE_READ",
      undefined,
      () => provider.getEncounterStatus(context, currentEncounterId),
    );
    return { data: { status }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/post", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_POST,
    );
    const chargeId = billingChargeId(request);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_CHARGE_POST",
      chargeId,
      () => provider.postCharge(writeContext(request, context), chargeId),
    );
    await projectBillingCharge(options, context, charge);
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/payments", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_PAYMENT_RECORD,
    );
    const chargeId = billingChargeId(request);
    const input = billingPaymentCreateSchema.parse(request.body);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_PAYMENT_RECORD",
      chargeId,
      () =>
        provider.recordPayment(writeContext(request, context), chargeId, input),
    );
    await projectBillingCharge(options, context, charge);
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/refunds", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_REFUND_RECORD,
    );
    const chargeId = billingChargeId(request);
    const input = billingRefundCreateSchema.parse(request.body);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_REFUND_RECORD",
      chargeId,
      () =>
        provider.recordRefund(writeContext(request, context), chargeId, input),
    );
    await projectBillingCharge(options, context, charge);
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/void", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_VOID,
    );
    const chargeId = billingChargeId(request);
    const input = billingChargeVoidSchema.parse(request.body);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_CHARGE_VOID",
      chargeId,
      () =>
        provider.voidCharge(writeContext(request, context), chargeId, input),
    );
    await projectBillingCharge(options, context, charge);
    return { data: { charge }, correlationId: request.id };
  });

  app.get("/v1/billing/daily-summary", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_DAILY_SUMMARY_READ,
    );
    const query = dailySummaryQuerySchema.parse(request.query);
    const dailySummary = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_DAILY_SUMMARY_READ",
      undefined,
      () => provider.getDailySummary(context, query),
    );
    return { data: { dailySummary }, correlationId: request.id };
  });

  app.post("/v1/billing/opening-receivables", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_OPENING_RECEIVABLE_IMPORT,
    );
    const input = billingOpeningReceivableImportSchema.parse(request.body);
    const charge = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_OPENING_RECEIVABLE_IMPORT",
      undefined,
      () =>
        provider.importOpeningReceivable(writeContext(request, context), input),
    );
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/expenses", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_EXPENSE_RECORD,
    );
    const input = billingExpenseCreateSchema.parse(request.body);
    const expense = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_EXPENSE_RECORD",
      undefined,
      () =>
        provider.recordExpense(
          writeContext(request, context),
          input,
          principal.id,
          actorRoleOf(principal, context),
        ),
    );
    return { data: { expense }, correlationId: request.id };
  });

  app.get("/v1/billing/expenses", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_EXPENSE_READ,
    );
    const query = billingExpenseQuerySchema.parse(request.query);
    const expenses = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_EXPENSE_READ",
      undefined,
      () => provider.listExpenses(context, query),
    );
    return { data: { expenses }, correlationId: request.id };
  });

  /**
   * 按原客户端幂等键只读核对支出写入状态（VR-029303 修复 #6）。
   * 纯只读：不创建、不提交、不作废任何 ERP 凭证，不持久化业务数据。
   * NOT_FOUND 不代表"未写入"，仅表示无从核实，仍须人工核对 ERP。
   */
  app.get("/v1/billing/expenses/by-operation-key", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_EXPENSE_READ,
    );
    const key = idempotencyKeySchema.parse(
      (request.query as { key?: unknown }).key,
    );
    const reconciliation = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_EXPENSE_READ",
      undefined,
      () => provider.reconcileExpenseByOperationKey(context, key),
    );
    return { data: { reconciliation }, correlationId: request.id };
  });

  app.post("/v1/billing/expenses/:expenseId/void", async (request) => {
    const { context, provider, principal } = await resolveAuthorized(
      request,
      options,
      authorizationActionIds.BILLING_EXPENSE_VOID,
    );
    const currentExpenseId = billingExpenseId(request);
    const input = billingExpenseVoidSchema.parse(request.body);
    const expense = await withAuditedWrite(
      options,
      request,
      principal,
      context,
      "BILLING_EXPENSE_VOID",
      undefined,
      () =>
        provider.voidExpense(
          writeContext(request, context),
          currentExpenseId,
          input,
        ),
      currentExpenseId,
    );
    return { data: { expense }, correlationId: request.id };
  });
}
