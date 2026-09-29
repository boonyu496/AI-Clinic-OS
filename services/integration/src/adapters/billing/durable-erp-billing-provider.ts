import { createHash, randomUUID } from "node:crypto";
import {
  lookupClinicErpMapping,
  type ClinicErpMapping,
} from "../../clinic-erp-mapping.js";
import {
  applyPayment,
  applyRefund,
  assembleDraftCharge,
  assembleOpeningReceivableCharge,
  assembleExpense,
  billingClinicTimezone,
  billingExpenseCategories,
  sumMinor,
  toBillableServiceItem,
  postDraftCharge,
  summarizeEncounterBilling,
  voidChargeRecord,
  voidExpenseRecord,
  type BillingCharge,
  type BillingChargeCreateInput,
  type BillingChargeVoidInput,
  type BillingOpeningReceivableImportInput,
  type BillingPaymentCreateInput,
  type BillingRefundCreateInput,
  type BillableServiceItem,
  type DailySummary,
  type DailySummaryQuery,
  type ServiceItemSearch,
  type BillingExpense,
  type BillingExpenseCreateInput,
  type BillingExpenseVoidInput,
  type BillingExpenseQuery,
} from "../../domain/billing.js";
import { AppError } from "../../errors.js";
import type { RequestContext } from "../../domain/patient.js";
import type { BillingChargeStore } from "../../ports/billing-charge-store.js";
import type {
  BillingOperationContext,
  BillingProvider,
  ExpenseWriteReconciliation,
} from "../../ports/billing-provider.js";
import type { ErpNextPriceReader } from "../../ports/erpnext-price-reader.js";
import type {
  ErpBillingReceipt,
  ErpNextBillingWriter,
} from "../../ports/erpnext-billing-writer.js";

function scopedOperation(
  context: BillingOperationContext,
  operation: string,
): string {
  return `${context.tenantId}:${context.clinicId}:${context.idempotencyKey}:${operation}`;
}

function invoiceIdentity(charge: BillingCharge) {
  return {
    sourceEventId: `billing:invoice:${charge.tenantId}:${charge.clinicId}:${charge.id}`,
    idempotencyKey: `chg-post-${charge.id}`,
  };
}

function stableSettlementId(
  context: BillingOperationContext,
  operation: "PAYMENT" | "REFUND",
  chargeId: string,
): string {
  return createHash("sha256")
    .update(
      [
        "aci0187-billing-settlement-v1",
        operation,
        context.tenantId,
        context.clinicId,
        chargeId,
        context.idempotencyKey,
      ].join(":"),
    )
    .digest("hex");
}

/**
 * 支出幂等 ID 的确定性派生（VR-029303 修复 #1）。
 * 与付款/退款的 stableSettlementId 同理：同一客户端幂等键在重试时必须
 * 产出同一 expenseId，从而使 writer 级幂等键 `chg-exp-<id>` 跨重试稳定，
 * 让 ERP 侧的幂等预查（findExpense）能命中首访凭证，杜绝重复记账。
 */
function stableExpenseId(context: BillingOperationContext): string {
  return `exp-${createHash("sha256")
    .update(
      [
        "aci0187-billing-expense-v1",
        context.tenantId,
        context.clinicId,
        context.idempotencyKey,
      ].join(":"),
    )
    .digest("hex")
    .slice(0, 16)}`;
}

/**
 * 支出写后审计/确认未决时的核对指引（VR-029303 修复 #7）。
 * 错误体必须携带 writer 级幂等键与原客户端幂等键，供只读核对使用。
 */
function unknownWriteMessage(
  action: string,
  writerKey: string,
  clientKey: string,
): string {
  return `${action}结果未决；ERP 侧操作键 ${writerKey}，原客户端幂等键 ${clientKey}；请保留原键、仅用原键只读核对，不得换键重试。`;
}

export class DurableErpBillingProvider implements BillingProvider {
  constructor(
    private readonly store: BillingChargeStore,
    private readonly priceReader: ErpNextPriceReader,
    private readonly billingWriter: ErpNextBillingWriter,
    private readonly mapping: ClinicErpMapping,
  ) {}

  async searchServiceItems(
    context: RequestContext,
    search: ServiceItemSearch,
  ): Promise<BillableServiceItem[]> {
    this.requireMapped(context);
    const prices = await this.priceReader.searchPrices(context, search);
    return prices.map(toBillableServiceItem);
  }

  async createCharge(
    context: BillingOperationContext,
    input: BillingChargeCreateInput,
  ): Promise<BillingCharge> {
    this.requireMapped(context);
    const replay = await this.replay(context, "create");
    if (replay) return replay;
    const prices = await Promise.all(
      input.lines.map((line) =>
        this.priceReader.getPrice(context, line.serviceItemId),
      ),
    );
    const charge = assembleDraftCharge({
      chargeId: randomUUID(),
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      businessDate: input.businessDate,
      currency: input.currency,
      createInput: input,
      prices: prices.filter((item): item is NonNullable<typeof item> =>
        Boolean(item),
      ),
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
      providerReference: `erpnext:item-price:${this.mapping.mappingVersion}`,
    });
    await this.persist(context, "create", charge);
    return charge;
  }

  async importOpeningReceivable(
    context: BillingOperationContext,
    input: BillingOpeningReceivableImportInput,
  ): Promise<BillingCharge> {
    this.requireMapped(context);
    const sourceKey = `opening:${input.sourceSystem}:${input.sourceId}`;
    const existingId = await this.store.findIdempotency(context, sourceKey);
    if (existingId) {
      const existing = await this.store.get(context, existingId);
      if (existing) return existing;
    }
    const replay = await this.replay(context, "opening");
    if (replay) return replay;
    const charge = assembleOpeningReceivableCharge({
      chargeId: randomUUID(),
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      importInput: input,
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    await this.persist(context, "opening", charge);
    await this.store.saveIdempotency(context, sourceKey, charge.id);
    return charge;
  }

  async getCharge(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined> {
    this.requireMapped(context);
    return this.store.get(context, chargeId);
  }

  async getEncounterStatus(context: RequestContext, encounterId: string) {
    // This read is served only from the tenant/clinic-scoped Integration store.
    // ERP mapping remains mandatory for every operation that reads or writes ERP.
    return summarizeEncounterBilling(
      encounterId,
      await this.store.listByClinic(context),
    );
  }

  async postCharge(
    context: BillingOperationContext,
    chargeId: string,
  ): Promise<BillingCharge> {
    const mapping = this.requireMapped(context);
    const replay = await this.replay(context, `post:${chargeId}`);
    if (replay) return replay;
    const existing = await this.requireCharge(context, chargeId);
    const posted = postDraftCharge(existing);
    if (posted.currency !== "CNY") {
      throw new AppError(
        409,
        "BILLING_CURRENCY_UNSUPPORTED",
        "当前 ERP 过账只接受 CNY。",
        false,
      );
    }
    const identity = invoiceIdentity(posted);
    const receipt = await this.billingWriter.postInvoice({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: context.correlationId,
      ...identity,
      customerCode: mapping.customerCode,
      currency: "CNY",
      businessDate: posted.businessDate,
      lines: posted.lines.map((line) => ({
        erpItemCode: line.erpItemCode,
        quantityDecimal: line.quantityDecimal,
        unitAmountMinor: line.unitAmountMinor,
      })),
    });
    this.requirePosted(receipt, "收费单过账");
    const withReference: BillingCharge = {
      ...posted,
      providerReference: receipt.erpDocumentId
        ? `erpnext:sales-invoice:${receipt.erpDocumentId}`.slice(0, 128)
        : posted.providerReference,
    };
    await this.persist(context, `post:${chargeId}`, withReference);
    return withReference;
  }

  async recordPayment(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingPaymentCreateInput,
  ): Promise<BillingCharge> {
    const mapping = this.requireMapped(context);
    const replay = await this.replay(context, `pay:${chargeId}`);
    if (replay) return replay;
    if (input.method !== "CASH") {
      throw new AppError(
        409,
        "BILLING_ERP_CASH_ONLY",
        "当前 ERP 收款只登记现金，外部已确认付款尚未映射到 Payment Entry。",
        false,
      );
    }
    const existing = await this.requireCharge(context, chargeId);
    const paymentId = stableSettlementId(context, "PAYMENT", existing.id);
    const invoice = invoiceIdentity(existing);
    const receipt = await this.billingWriter.postPayment({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: context.correlationId,
      sourceEventId: `billing:payment:${paymentId}`,
      idempotencyKey: `chg-pay-${paymentId}`,
      customerCode: mapping.customerCode,
      currency: "CNY",
      businessDate: existing.businessDate,
      amountMinor: input.amountMinor,
      modeOfPayment: "Cash",
      invoiceSourceEventId: invoice.sourceEventId,
      invoiceIdempotencyKey: invoice.idempotencyKey,
    });
    this.requirePosted(receipt, "收款");
    const updated = applyPayment(existing, {
      paymentId,
      method: input.method,
      amountMinor: input.amountMinor,
      receivedAt: new Date().toISOString(),
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    await this.persist(context, `pay:${chargeId}`, updated);
    return updated;
  }

  async recordRefund(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingRefundCreateInput,
  ): Promise<BillingCharge> {
    const mapping = this.requireMapped(context);
    const replay = await this.replay(context, `refund:${chargeId}`);
    if (replay) return replay;
    if (input.method !== "CASH") {
      throw new AppError(
        409,
        "BILLING_ERP_CASH_ONLY",
        "当前 ERP 退款只登记现金。",
        false,
      );
    }
    const existing = await this.requireCharge(context, chargeId);
    const refundId = stableSettlementId(context, "REFUND", existing.id);
    const invoice = invoiceIdentity(existing);
    const receipt = await this.billingWriter.postRefund({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: context.correlationId,
      sourceEventId: `billing:refund:${refundId}`,
      idempotencyKey: `chg-ref-${refundId}`,
      customerCode: mapping.customerCode,
      currency: "CNY",
      businessDate: existing.businessDate,
      amountMinor: input.amountMinor,
      modeOfPayment: "Cash",
      invoiceSourceEventId: invoice.sourceEventId,
      invoiceIdempotencyKey: invoice.idempotencyKey,
    });
    this.requirePosted(receipt, "退款");
    const updated = applyRefund(existing, {
      refundId,
      method: input.method,
      amountMinor: input.amountMinor,
      reason: input.reason,
      reasonCode: input.reasonCode,
      refundedAt: new Date().toISOString(),
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    await this.persist(context, `refund:${chargeId}`, updated);
    return updated;
  }

  async voidCharge(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingChargeVoidInput,
  ): Promise<BillingCharge> {
    this.requireMapped(context);
    const replay = await this.replay(context, `void:${chargeId}`);
    if (replay) return replay;
    const existing = await this.requireCharge(context, chargeId);
    const locallyVoided = voidChargeRecord(
      existing,
      input,
      new Date().toISOString(),
    );
    if (existing.origin !== "OPENING_RECEIVABLE") {
      const invoice = invoiceIdentity(existing);
      const receipt = await this.billingWriter.voidInvoice({
        scope: { tenantId: context.tenantId, clinicId: context.clinicId },
        correlationId: context.correlationId,
        ...invoice,
      });
      this.requirePosted(receipt, "作废");
    }
    await this.persist(context, `void:${chargeId}`, locallyVoided);
    return locallyVoided;
  }

  async getDailySummary(
    context: RequestContext,
    query: DailySummaryQuery,
  ): Promise<DailySummary> {
    this.requireMapped(context);
    if (!this.billingWriter.postExpense) {
      throw new AppError(
        503,
        "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
        "支出账本尚未接入 ERP，日结结果不可核实。",
        true,
      );
    }

    const result = await this.billingWriter.queryDailyClose({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: randomUUID(),
      businessDate: query.date,
      clinicTimezone: this.mapping.timezone ?? billingClinicTimezone,
      currency: "CNY",
    });

    if (result.outcome === "UNKNOWN") {
      throw new AppError(
        503,
        "BILLING_DAILY_CLOSE_UNAVAILABLE",
        "ERP 日结对账结果未决，请稍后重试。",
        true,
      );
    }

    const expensesOnDate = await this.listExpensesFromStore(context, {
      date: query.date,
    });
    const expenseTotalMinor = sumMinor(
      expensesOnDate
        .filter((e) => e.status === "RECORDED")
        .map((e) => e.amountMinor),
    );

    const byPaymentMethod = result.byPaymentMethod.map((row) => {
      const expMinor = sumMinor(
        expensesOnDate
          .filter(
            (e) => e.status === "RECORDED" && e.paymentMethod === row.method,
          )
          .map((e) => e.amountMinor),
      );
      return {
        method: row.method,
        receivedMinor: row.receivedMinor,
        refundMinor: row.refundMinor,
        expenseMinor: expMinor,
        netMinor: row.receivedMinor - row.refundMinor - expMinor,
      };
    });

    // 维度二（收付实现制 / 资金自然日口径）以 ERP writer 为准：
    // 按 posting_date 聚合的现金实收 / 现金退款 / 现金支出与钱箱净变动。
    // 本地 byPaymentMethod 行仍保留维度一（业务日口径）+ 本地支出明细。
    const netCashDrawerMinor = result.netCashDrawerMinor;

    const byExpenseCategory = billingExpenseCategories.map((category) => {
      const matching = expensesOnDate.filter(
        (e) => e.status === "RECORDED" && e.category === category,
      );
      return {
        category,
        totalMinor: sumMinor(matching.map((e) => e.amountMinor)),
        count: matching.length,
      };
    });

    return {
      businessDate: result.businessDate,
      clinicTimezone: result.clinicTimezone,
      currency: result.currency,
      dailyCloseContractVersion: result.dailyCloseContractVersion,
      postedChargeTotalMinor: result.postedChargeTotalMinor,
      postedChargeCount: result.postedChargeCount,
      voidedChargeCount: result.voidedChargeCount,
      voidedChargeTotalMinor: result.voidedChargeTotalMinor,
      receivedTotalMinor: result.receivedTotalMinor,
      outstandingTotalMinor: result.outstandingTotalMinor,
      refundTotalMinor: result.refundTotalMinor,
      expenseTotalMinor,
      cashReceivedMinor: result.cashReceivedMinor,
      cashRefundMinor: result.cashRefundMinor,
      cashExpenseMinor: result.cashExpenseMinor,
      netCashDrawerMinor,
      varianceMinor: result.varianceMinor,
      varianceAdjusted: false,
      byPaymentMethod,
      byServiceItem: result.byServiceItem.map((row) => ({
        serviceItemId: row.erpItemCode.slice(0, 64),
        serviceName: row.serviceName,
        postedChargeTotalMinor: row.postedChargeTotalMinor,
        postedChargeCount: row.postedChargeCount,
      })),
      byExpenseCategory,
    };
  }

  async recordExpense(
    context: BillingOperationContext,
    input: BillingExpenseCreateInput,
    actorId: string,
    actorRole: string,
  ): Promise<BillingExpense> {
    this.requireMapped(context);
    if (!this.billingWriter.postExpense) {
      throw new AppError(
        503,
        "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
        "支出账本尚未接入 ERP，无法登记支出。",
        true,
      );
    }

    const replay = await this.replayExpense(context, "expense-record");
    if (replay) return replay;

    if (input.paymentMethod !== "CASH") {
      throw new AppError(
        409,
        "BILLING_ERP_CASH_ONLY",
        "当前 ERP 支出只登记现金。",
        false,
      );
    }

    const expense = assembleExpense({
      expenseId: stableExpenseId(context),
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      createInput: input,
      actorId,
      actorRole,
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });

    const receipt = await this.billingWriter.postExpense({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: context.correlationId,
      sourceEventId: `billing:expense:${expense.id}`,
      idempotencyKey: `chg-exp-${expense.id}`,
      currency: "CNY",
      businessDate: expense.businessDate,
      amountMinor: expense.amountMinor,
      modeOfPayment: "Cash",
      category: expense.category,
      payee: expense.payee,
      description: expense.description,
    });

    if (receipt.outcome === "UNKNOWN") {
      throw new AppError(
        503,
        "BILLING_WRITE_OUTCOME_UNKNOWN",
        unknownWriteMessage(
          "支出凭证提交",
          `chg-exp-${expense.id}`,
          context.idempotencyKey,
        ),
        false,
      );
    }
    if (receipt.outcome === "REJECTED") {
      throw new AppError(
        409,
        receipt.rejectionCode ?? "BILLING_REJECTED",
        "ERP 支出过账被拒绝。",
        false,
      );
    }

    await this.persistExpense(context, "expense-record", expense);
    return expense;
  }

  async listExpenses(
    context: RequestContext,
    query: BillingExpenseQuery,
  ): Promise<BillingExpense[]> {
    this.requireMapped(context);
    if (!this.billingWriter.postExpense) {
      throw new AppError(
        503,
        "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
        "支出账本尚未接入 ERP，无法核实支出明细。",
        true,
      );
    }
    return this.listExpensesFromStore(context, query);
  }

  async voidExpense(
    context: BillingOperationContext,
    expenseId: string,
    input: BillingExpenseVoidInput,
  ): Promise<BillingExpense> {
    this.requireMapped(context);
    if (!this.billingWriter.voidExpense) {
      throw new AppError(
        503,
        "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
        "支出账本尚未接入 ERP，无法作废支出。",
        true,
      );
    }

    const replay = await this.replayExpense(context, `void:${expenseId}`);
    if (replay) return replay;

    const existing = await this.requireExpense(context, expenseId);
    const locallyVoided = voidExpenseRecord(
      existing,
      input,
      new Date().toISOString(),
    );

    const receipt = await this.billingWriter.voidExpense({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: context.correlationId,
      sourceEventId: `billing:expense:void:${expenseId}`,
      idempotencyKey: `exp-void-${expenseId}`,
    });

    if (receipt.outcome === "UNKNOWN") {
      throw new AppError(
        503,
        "BILLING_WRITE_OUTCOME_UNKNOWN",
        unknownWriteMessage(
          "作废支出",
          `exp-void-${expenseId}`,
          context.idempotencyKey,
        ),
        false,
      );
    }
    if (receipt.outcome === "REJECTED") {
      throw new AppError(
        409,
        receipt.rejectionCode ?? "BILLING_REJECTED",
        "ERP 作废支出被拒绝。",
        false,
      );
    }

    await this.persistExpense(context, `void:${expenseId}`, locallyVoided);
    return locallyVoided;
  }

  /**
   * 按原客户端幂等键只读核对支出写入状态（VR-029303 修复 #6）。
   * 纯只读：不创建、不提交、不作废任何 ERP 凭证，不持久化任何业务数据。
   * 1. 先查本地幂等重放（已确认入账且审计成功）；
   * 2. 再用确定性 writer 键透传 writer.queryExpense 查 ERP 侧是否存在该凭证；
   * 3. 任一环节 UNKNOWN → 如实返回 ERP_OUTCOME_UNKNOWN；
   * 4. 都找不到 → NOT_FOUND（注意：NOT_FOUND 不能证明"未写入"，仅表示无从核实）。
   */
  async reconcileExpenseByOperationKey(
    context: RequestContext,
    idempotencyKey: string,
  ): Promise<ExpenseWriteReconciliation> {
    this.requireMapped(context);
    const operationContext: BillingOperationContext = {
      ...context,
      correlationId: `reconcile:${idempotencyKey}`,
      sourceOperationId: `billing:reconcile:${idempotencyKey}`,
      idempotencyKey,
    };
    const local = await this.replayExpense(operationContext, "expense-record");
    if (local) {
      return { status: "RECORDED", expense: local };
    }
    if (!this.billingWriter.queryExpense) {
      throw new AppError(
        503,
        "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
        "支出账本尚未接入 ERP，无法核对支出状态。",
        true,
      );
    }
    const expenseId = stableExpenseId(operationContext);
    const writerKey = `chg-exp-${expenseId}`;
    const receipt = await this.billingWriter.queryExpense({
      scope: { tenantId: context.tenantId, clinicId: context.clinicId },
      correlationId: operationContext.correlationId,
      sourceEventId: `billing:expense:${expenseId}`,
      idempotencyKey: writerKey,
    });
    if (!receipt) {
      return {
        status: "NOT_FOUND",
        writerKey,
        clientKey: idempotencyKey,
      };
    }
    if (receipt.outcome === "POSTED") {
      return {
        status: "ERP_POSTED",
        writerKey,
        clientKey: idempotencyKey,
        ...(receipt.erpDocumentId
          ? { erpDocumentId: receipt.erpDocumentId }
          : {}),
      };
    }
    return {
      status: "ERP_OUTCOME_UNKNOWN",
      writerKey,
      clientKey: idempotencyKey,
      ...(receipt.erpDocumentId
        ? { erpDocumentId: receipt.erpDocumentId }
        : {}),
    };
  }

  private async getExpense(
    context: RequestContext,
    expenseId: string,
  ): Promise<BillingExpense | undefined> {
    if (this.store.getExpense) {
      return this.store.getExpense(context, expenseId);
    }
    return undefined;
  }

  private async requireExpense(
    context: RequestContext,
    expenseId: string,
  ): Promise<BillingExpense> {
    const expense = await this.getExpense(context, expenseId);
    if (!expense) {
      throw new AppError(
        404,
        "BILLING_EXPENSE_NOT_FOUND",
        "当前诊所未找到该支出记录。",
        false,
      );
    }
    return expense;
  }

  private async listExpensesFromStore(
    context: RequestContext,
    query: BillingExpenseQuery,
  ): Promise<BillingExpense[]> {
    if (!this.store.listExpensesByClinic) return [];
    const all = await this.store.listExpensesByClinic(context);
    return all
      .filter((e) => (query.date ? e.businessDate === query.date : true))
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  private async persistExpense(
    context: BillingOperationContext,
    operation: string,
    expense: BillingExpense,
  ): Promise<void> {
    if (this.store.saveExpense) {
      await this.store.saveExpense(context, expense);
    }
    await this.store.saveIdempotency(
      context,
      scopedOperation(context, operation),
      expense.id,
    );
  }

  private async replayExpense(
    context: BillingOperationContext,
    operation: string,
  ): Promise<BillingExpense | undefined> {
    const expenseId = await this.store.findIdempotency(
      context,
      scopedOperation(context, operation),
    );
    return expenseId ? this.getExpense(context, expenseId) : undefined;
  }

  private requireMapped(context: RequestContext): ClinicErpMapping {
    const lookup = lookupClinicErpMapping(this.mapping, context);
    if (lookup.status === "mapped") return lookup.mapping;
    throw new AppError(
      403,
      "CLINIC_ERP_MAPPING_SCOPE_MISMATCH",
      "当前诊所未授权使用该 ERP 公司、库位或客户映射。",
      false,
    );
  }

  private async requireCharge(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge> {
    const charge = await this.store.get(context, chargeId);
    if (!charge) {
      throw new AppError(
        404,
        "BILLING_CHARGE_NOT_FOUND",
        "当前诊所未找到该收费记录。",
        false,
      );
    }
    return charge;
  }

  private requirePosted(receipt: ErpBillingReceipt, action: string): void {
    if (receipt.outcome === "POSTED") return;
    if (receipt.outcome === "UNKNOWN") {
      throw new AppError(
        503,
        "ERPNEXT_BILLING_OUTCOME_UNKNOWN",
        `${action}结果未知，必须先对账，系统不会当作成功。`,
        true,
      );
    }
    const code = receipt.rejectionCode ?? "ERPNEXT_BILLING_REJECTED";
    throw new AppError(409, code, `${action}被 ERP 拒绝。`, false);
  }

  private async replay(
    context: BillingOperationContext,
    operation: string,
  ): Promise<BillingCharge | undefined> {
    const chargeId = await this.store.findIdempotency(
      context,
      scopedOperation(context, operation),
    );
    return chargeId ? this.store.get(context, chargeId) : undefined;
  }

  private async persist(
    context: BillingOperationContext,
    operation: string,
    charge: BillingCharge,
  ): Promise<void> {
    await this.store.save(context, charge);
    await this.store.saveIdempotency(
      context,
      scopedOperation(context, operation),
      charge.id,
    );
  }
}
