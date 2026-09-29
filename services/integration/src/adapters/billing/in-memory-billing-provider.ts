import { randomUUID } from "node:crypto";
import {
  applyPayment,
  applyRefund,
  assembleDraftCharge,
  assembleExpense,
  assembleOpeningReceivableCharge,
  aggregateDailySummary,
  billingClinicTimezone,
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
import type {
  BillingOperationContext,
  BillingProvider,
  ExpenseWriteReconciliation,
} from "../../ports/billing-provider.js";
import type { ErpNextPriceReader } from "../../ports/erpnext-price-reader.js";

function scopedKey(context: RequestContext, id: string): string {
  return `${context.tenantId}:${context.clinicId}:${id}`;
}

export class InMemoryBillingProvider implements BillingProvider {
  private readonly charges = new Map<string, BillingCharge>();
  private readonly expenses = new Map<string, BillingExpense>();
  private readonly idempotency = new Map<string, string>();
  private sequence = 0;
  private expenseSequence = 0;

  constructor(private readonly priceReader: ErpNextPriceReader) {}

  async searchServiceItems(
    context: RequestContext,
    search: ServiceItemSearch,
  ): Promise<BillableServiceItem[]> {
    const prices = await this.priceReader.searchPrices(context, search);
    return prices.map(toBillableServiceItem);
  }

  async createCharge(
    context: BillingOperationContext,
    input: BillingChargeCreateInput,
  ): Promise<BillingCharge> {
    const replay = this.replay(context, "create");
    if (replay) return replay;
    const prices = await Promise.all(
      input.lines.map((line) =>
        this.priceReader.getPrice(context, line.serviceItemId),
      ),
    );
    this.sequence += 1;
    const charge = assembleDraftCharge({
      chargeId: `chg-${this.sequence}`,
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
      providerReference: "memory:erpnext-item-price",
    });
    this.store(context, "create", charge);
    return charge;
  }

  async importOpeningReceivable(
    context: BillingOperationContext,
    input: BillingOpeningReceivableImportInput,
  ): Promise<BillingCharge> {
    const sourceKey = `${scopedKey(context, input.sourceSystem)}:${input.sourceId}`;
    const existingId = this.idempotency.get(`opening:${sourceKey}`);
    if (existingId) {
      const existing = this.charges.get(scopedKey(context, existingId));
      if (existing) return existing;
    }
    const replay = this.replay(context, "opening");
    if (replay) return replay;
    this.sequence += 1;
    const charge = assembleOpeningReceivableCharge({
      chargeId: `oar-${this.sequence}`,
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      importInput: input,
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    this.store(context, "opening", charge);
    this.idempotency.set(`opening:${sourceKey}`, charge.id);
    return charge;
  }

  async getCharge(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined> {
    return this.charges.get(scopedKey(context, chargeId));
  }

  async getEncounterStatus(context: RequestContext, encounterId: string) {
    const prefix = `${context.tenantId}:${context.clinicId}:`;
    const charges = [...this.charges.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, charge]) => charge);
    return summarizeEncounterBilling(encounterId, charges);
  }

  async postCharge(
    context: BillingOperationContext,
    chargeId: string,
  ): Promise<BillingCharge> {
    const replay = this.replay(context, `post:${chargeId}`);
    if (replay) return replay;
    const existing = this.requireCharge(context, chargeId);
    const posted = postDraftCharge(existing);
    this.store(context, `post:${chargeId}`, posted);
    return posted;
  }

  async recordPayment(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingPaymentCreateInput,
  ): Promise<BillingCharge> {
    const replay = this.replay(context, `pay:${chargeId}`);
    if (replay) return replay;
    const existing = this.requireCharge(context, chargeId);
    const updated = applyPayment(existing, {
      paymentId: `pay-${randomUUID().slice(0, 8)}`,
      method: input.method,
      amountMinor: input.amountMinor,
      receivedAt: new Date().toISOString(),
      ...(input.externalChannel
        ? { externalChannel: input.externalChannel }
        : {}),
      ...(input.externalReference
        ? { externalReference: input.externalReference }
        : {}),
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    this.store(context, `pay:${chargeId}`, updated);
    return updated;
  }

  async recordRefund(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingRefundCreateInput,
  ): Promise<BillingCharge> {
    const replay = this.replay(context, `refund:${chargeId}`);
    if (replay) return replay;
    const existing = this.requireCharge(context, chargeId);
    const updated = applyRefund(existing, {
      refundId: `ref-${randomUUID().slice(0, 8)}`,
      method: input.method,
      amountMinor: input.amountMinor,
      reason: input.reason,
      reasonCode: input.reasonCode,
      refundedAt: new Date().toISOString(),
      ...(input.externalChannel
        ? { externalChannel: input.externalChannel }
        : {}),
      ...(input.externalReference
        ? { externalReference: input.externalReference }
        : {}),
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    this.store(context, `refund:${chargeId}`, updated);
    return updated;
  }

  async voidCharge(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingChargeVoidInput,
  ): Promise<BillingCharge> {
    const replay = this.replay(context, `void:${chargeId}`);
    if (replay) return replay;
    const existing = this.requireCharge(context, chargeId);
    const updated = voidChargeRecord(existing, input, new Date().toISOString());
    this.store(context, `void:${chargeId}`, updated);
    return updated;
  }

  async getDailySummary(
    context: RequestContext,
    query: DailySummaryQuery,
  ): Promise<DailySummary> {
    const prefix = `${context.tenantId}:${context.clinicId}:`;
    const charges = [...this.charges.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, charge]) => charge);
    const expenses = [...this.expenses.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, expense]) => expense);
    const currency = charges[0]?.currency ?? expenses[0]?.currency ?? "CNY";
    return aggregateDailySummary({
      businessDate: query.date,
      clinicTimezone: billingClinicTimezone,
      currency,
      charges,
      expenses,
    });
  }

  async recordExpense(
    context: BillingOperationContext,
    input: BillingExpenseCreateInput,
    actorId: string,
    actorRole: string,
  ): Promise<BillingExpense> {
    const replayKey = `${scopedKey(context, context.idempotencyKey)}:expense-record`;
    const existingId = this.idempotency.get(replayKey);
    if (existingId) {
      const existing = this.expenses.get(scopedKey(context, existingId));
      if (existing) return existing;
    }
    this.expenseSequence += 1;
    const expense = assembleExpense({
      expenseId: `exp-${this.expenseSequence}`,
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      createInput: input,
      actorId,
      actorRole,
      sourceOperationId: context.sourceOperationId,
      correlationId: context.correlationId,
    });
    this.expenses.set(scopedKey(context, expense.id), expense);
    this.idempotency.set(replayKey, expense.id);
    return expense;
  }

  async listExpenses(
    context: RequestContext,
    query: BillingExpenseQuery,
  ): Promise<BillingExpense[]> {
    const prefix = `${context.tenantId}:${context.clinicId}:`;
    return [...this.expenses.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, expense]) => expense)
      .filter((expense) =>
        query.date ? expense.businessDate === query.date : true,
      )
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async voidExpense(
    context: BillingOperationContext,
    expenseId: string,
    input: BillingExpenseVoidInput,
  ): Promise<BillingExpense> {
    const replayKey = `${scopedKey(context, context.idempotencyKey)}:expense-void:${expenseId}`;
    const existingId = this.idempotency.get(replayKey);
    if (existingId) {
      const existing = this.expenses.get(scopedKey(context, existingId));
      if (existing) return existing;
    }
    const key = scopedKey(context, expenseId);
    const existing = this.expenses.get(key);
    if (!existing) {
      throw new AppError(
        404,
        "BILLING_EXPENSE_NOT_FOUND",
        "当前诊所未找到该支出记录。",
        false,
      );
    }
    const updated = voidExpenseRecord(
      existing,
      input,
      new Date().toISOString(),
    );
    this.expenses.set(key, updated);
    this.idempotency.set(replayKey, updated.id);
    return updated;
  }

  /**
   * 内存实现的只读核对：仅查本地幂等映射；内存实现无 ERP 侧，
   * 未命中即 NOT_FOUND（调用方须知：不能证明未写入）。
   */
  async reconcileExpenseByOperationKey(
    context: RequestContext,
    idempotencyKey: string,
  ): Promise<ExpenseWriteReconciliation> {
    const replayKey = `${scopedKey(context, idempotencyKey)}:expense-record`;
    const existingId = this.idempotency.get(replayKey);
    const existing = existingId
      ? this.expenses.get(scopedKey(context, existingId))
      : undefined;
    if (existing) return { status: "RECORDED", expense: existing };
    return { status: "NOT_FOUND", clientKey: idempotencyKey };
  }

  private requireCharge(
    context: RequestContext,
    chargeId: string,
  ): BillingCharge {
    const charge = this.charges.get(scopedKey(context, chargeId));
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

  private replay(
    context: BillingOperationContext,
    operation: string,
  ): BillingCharge | undefined {
    const key = `${scopedKey(context, context.idempotencyKey)}:${operation}`;
    const chargeId = this.idempotency.get(key);
    return chargeId
      ? this.charges.get(scopedKey(context, chargeId))
      : undefined;
  }

  private store(
    context: BillingOperationContext,
    operation: string,
    charge: BillingCharge,
  ): void {
    this.charges.set(scopedKey(context, charge.id), charge);
    this.idempotency.set(
      `${scopedKey(context, context.idempotencyKey)}:${operation}`,
      charge.id,
    );
  }
}
