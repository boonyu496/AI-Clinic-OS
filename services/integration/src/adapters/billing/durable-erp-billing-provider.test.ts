import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { DurableErpBillingProvider } from "./durable-erp-billing-provider.js";
import { BillingProviderReconciliationGateway } from "../today-board/billing-reconciliation-gateway.js";
import type { ClinicErpMapping } from "../../clinic-erp-mapping.js";
import {
  syntheticTestItemPrices,
  InMemoryErpNextPriceReader,
} from "../erpnext/in-memory-erpnext-price-reader.js";
import type { BillingCharge } from "../../domain/billing.js";
import type { BillingChargeStore } from "../../ports/billing-charge-store.js";
import type { ErpNextBillingWriter } from "../../ports/erpnext-billing-writer.js";
import { AppError } from "../../errors.js";

const mapping: ClinicErpMapping = {
  tenantId: "tenant-lab",
  clinicId: "clinic-lab",
  company: "AI Clinic Synthetic",
  warehouseCode: "Stores - ACS",
  customerCode: "ACI0147-SYNTH-CUSTOMER",
  timezone: "Asia/Shanghai",
  mappingVersion: "aci0165-clinic-erp-mapping-v1",
};

const scope = { tenantId: "tenant-lab", clinicId: "clinic-lab" };

function operationContext(idempotencyKey: string) {
  return {
    ...scope,
    correlationId: randomUUID(),
    sourceOperationId: `billing:${idempotencyKey}`,
    idempotencyKey,
  };
}

class MemoryChargeStore implements BillingChargeStore {
  private readonly charges = new Map<string, BillingCharge>();
  private readonly idempotency = new Map<string, string>();

  async get(_context: typeof scope, chargeId: string) {
    return this.charges.get(chargeId);
  }
  async listByClinic() {
    return [...this.charges.values()];
  }
  async save(_context: typeof scope, charge: BillingCharge) {
    this.charges.set(charge.id, charge);
  }
  async findIdempotency(_context: typeof scope, operationKey: string) {
    return this.idempotency.get(operationKey);
  }
  async saveIdempotency(
    _context: typeof scope,
    operationKey: string,
    chargeId: string,
  ) {
    this.idempotency.set(operationKey, chargeId);
  }
  private readonly expenses = new Map<string, BillingExpense>();
  async getExpense(_context: typeof scope, expenseId: string) {
    return this.expenses.get(expenseId);
  }
  async listExpensesByClinic() {
    return [...this.expenses.values()];
  }
  async saveExpense(_context: typeof scope, expense: BillingExpense) {
    this.expenses.set(expense.id, expense);
  }
}

function writerSpy(): ErpNextBillingWriter {
  return {
    postInvoice: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "SINV-0001",
    }),
    queryInvoice: vi.fn(),
    postPayment: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "PAYMENT_ENTRY",
      erpDocumentId: "PE-0001",
    }),
    queryPayment: vi.fn(),
    postRefund: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "PAYMENT_REFUND",
      erpDocumentId: "PE-0002",
    }),
    queryRefund: vi.fn(),
    voidInvoice: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "SALES_INVOICE",
      erpDocumentId: "SINV-0001",
    }),
    queryDailyClose: vi.fn().mockResolvedValue({
      outcome: "READY",
      businessDate: "2026-09-10",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "aci0293-daily-close-v2",
      postedChargeTotalMinor: 3000,
      postedChargeCount: 1,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 3000,
      outstandingTotalMinor: 0,
      refundTotalMinor: 0,
      varianceMinor: 0,
      varianceAdjusted: false,
      cashReceivedMinor: 3000,
      cashRefundMinor: 0,
      cashExpenseMinor: 0,
      netCashDrawerMinor: 3000,
      byPaymentMethod: [
        { method: "CASH", receivedMinor: 3000, refundMinor: 0, netMinor: 3000 },
      ],
      byServiceItem: [
        {
          erpItemCode: "ITEM-CONSULT",
          serviceName: "普通门诊",
          postedChargeTotalMinor: 3000,
          postedChargeCount: 1,
        },
      ],
    }),
  };
}

describe("DurableErpBillingProvider", () => {
  it("carries cross-day cash receipts, refunds and expense through the production Provider gateway", async () => {
    const close = {
      outcome: "READY",
      businessDate: "2026-09-11",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "aci0293-daily-close-v2",
      postedChargeTotalMinor: 0,
      postedChargeCount: 0,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 0,
      outstandingTotalMinor: 0,
      refundTotalMinor: 0,
      varianceMinor: 0,
      varianceAdjusted: false,
      cashReceivedMinor: 4000,
      cashRefundMinor: 1000,
      cashExpenseMinor: 2500,
      netCashDrawerMinor: 500,
      byPaymentMethod: [],
      byServiceItem: [],
    };
    const writer: ErpNextBillingWriter = {
      ...writerSpy(),
      postExpense: vi.fn(),
      queryDailyClose: vi.fn().mockResolvedValue(close),
    };
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const reconciliation = new BillingProviderReconciliationGateway(provider);
    await expect(
      reconciliation.getReconciliationSummary(scope, "2026-09-11"),
    ).resolves.toEqual({
      varianceMinor: 0,
      postedChargeCount: 0,
      netCashDrawerMinor: 500,
    });
    expect(writer.queryDailyClose).toHaveBeenCalledWith(
      expect.objectContaining({ businessDate: "2026-09-11" }),
    );

    vi.mocked(writer.queryDailyClose).mockResolvedValueOnce({
      ...close,
      netCashDrawerMinor: undefined,
    } as never);
    await expect(
      reconciliation.getReconciliationSummary(scope, "2026-09-11"),
    ).rejects.toThrow("Daily close summary is incomplete");
  });
  it("rejects a different tenant/clinic than the mapping", async () => {
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writerSpy(),
      mapping,
    );
    await expect(
      provider.searchServiceItems(
        { tenantId: "tenant-other", clinicId: "clinic-lab" },
        { active: true },
      ),
    ).rejects.toMatchObject({ code: "CLINIC_ERP_MAPPING_SCOPE_MISMATCH" });
  });

  it("reads the scoped local encounter status before an ERP mapping is aligned", async () => {
    const writer = writerSpy();
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );

    await expect(
      provider.getEncounterStatus(
        { tenantId: "CLN-PROD-001", clinicId: "CLN-MAIN-001" },
        "encounter-current",
      ),
    ).resolves.toEqual({
      encounterId: "encounter-current",
      status: "NOT_STARTED",
      chargeCount: 0,
    });
    expect(writer.postInvoice).not.toHaveBeenCalled();
    expect(writer.queryInvoice).not.toHaveBeenCalled();
  });

  it("creates, posts and cash-pays a charge through the ERP writer", async () => {
    const writer = writerSpy();
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(syntheticTestItemPrices),
      writer,
      mapping,
    );
    const created = await provider.createCharge(operationContext("create-1"), {
      businessDate: "2026-09-10",
      currency: "CNY",
      lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
    });
    expect(created.status).toBe("DRAFT");
    const posted = await provider.postCharge(
      operationContext("post-1"),
      created.id,
    );
    expect(posted.status).toBe("POSTED");
    expect(writer.postInvoice).toHaveBeenCalledOnce();
    const paid = await provider.recordPayment(
      operationContext("pay-1"),
      created.id,
      { method: "CASH", amountMinor: posted.outstandingMinor },
    );
    expect(paid.settlementStatus).toBe("PAID");
    expect(writer.postPayment).toHaveBeenCalledOnce();
  });

  it("does not persist a posted charge when ERP outcome is unknown", async () => {
    const writer = writerSpy();
    writer.postInvoice = vi.fn().mockResolvedValue({
      outcome: "UNKNOWN",
      kind: "SALES_INVOICE",
    });
    const store = new MemoryChargeStore();
    const provider = new DurableErpBillingProvider(
      store,
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const created = await provider.createCharge(operationContext("create-2"), {
      businessDate: "2026-09-10",
      currency: "CNY",
      lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
    });
    await expect(
      provider.postCharge(operationContext("post-2"), created.id),
    ).rejects.toBeInstanceOf(AppError);
    const stored = await store.get(scope, created.id);
    expect(stored?.status).toBe("DRAFT");
  });

  it("reuses the same ERP payment identity after timeout-after-success", async () => {
    const writer = writerSpy();
    writer.postPayment = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "UNKNOWN",
        kind: "PAYMENT_ENTRY",
      })
      .mockResolvedValueOnce({
        outcome: "POSTED",
        kind: "PAYMENT_ENTRY",
        erpDocumentId: "PE-TIMEOUT-1",
      });
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(syntheticTestItemPrices),
      writer,
      mapping,
    );
    const created = await provider.createCharge(
      operationContext("create-timeout-payment"),
      {
        businessDate: "2026-09-10",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    );
    const posted = await provider.postCharge(
      operationContext("post-timeout-payment"),
      created.id,
    );
    const paymentContext = operationContext("pay-timeout-payment");

    await expect(
      provider.recordPayment(paymentContext, created.id, {
        method: "CASH",
        amountMinor: posted.outstandingMinor,
      }),
    ).rejects.toMatchObject({ code: "ERPNEXT_BILLING_OUTCOME_UNKNOWN" });
    await expect(
      provider.recordPayment(paymentContext, created.id, {
        method: "CASH",
        amountMinor: posted.outstandingMinor,
      }),
    ).resolves.toMatchObject({ settlementStatus: "PAID" });

    const first = vi.mocked(writer.postPayment).mock.calls[0]?.[0];
    const replay = vi.mocked(writer.postPayment).mock.calls[1]?.[0];
    expect(replay).toMatchObject({
      sourceEventId: first?.sourceEventId,
      idempotencyKey: first?.idempotencyKey,
    });
  });

  it("uses one ERP payment identity for concurrent requests with the same key", async () => {
    const writer = writerSpy();
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(syntheticTestItemPrices),
      writer,
      mapping,
    );
    const created = await provider.createCharge(
      operationContext("create-concurrent-payment"),
      {
        businessDate: "2026-09-10",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    );
    const posted = await provider.postCharge(
      operationContext("post-concurrent-payment"),
      created.id,
    );

    const results = await Promise.all([
      provider.recordPayment(
        operationContext("pay-concurrent-payment"),
        created.id,
        { method: "CASH", amountMinor: posted.outstandingMinor },
      ),
      provider.recordPayment(
        operationContext("pay-concurrent-payment"),
        created.id,
        { method: "CASH", amountMinor: posted.outstandingMinor },
      ),
    ]);

    expect(results.every((charge) => charge.payments.length === 1)).toBe(true);
    const attempts = vi
      .mocked(writer.postPayment)
      .mock.calls.map(([input]) => ({
        sourceEventId: input.sourceEventId,
        idempotencyKey: input.idempotencyKey,
      }));
    expect(new Set(attempts.map((item) => item.sourceEventId)).size).toBe(1);
    expect(new Set(attempts.map((item) => item.idempotencyKey)).size).toBe(1);
  });

  it("reuses the same ERP refund identity after timeout-after-success", async () => {
    const writer = writerSpy();
    writer.postRefund = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "UNKNOWN",
        kind: "PAYMENT_REFUND",
      })
      .mockResolvedValueOnce({
        outcome: "POSTED",
        kind: "PAYMENT_REFUND",
        erpDocumentId: "PE-REFUND-TIMEOUT-1",
      });
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(syntheticTestItemPrices),
      writer,
      mapping,
    );
    const created = await provider.createCharge(
      operationContext("create-timeout-refund"),
      {
        businessDate: "2026-09-10",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
    );
    const posted = await provider.postCharge(
      operationContext("post-timeout-refund"),
      created.id,
    );
    await provider.recordPayment(
      operationContext("pay-timeout-refund"),
      created.id,
      { method: "CASH", amountMinor: posted.outstandingMinor },
    );
    const refundContext = operationContext("refund-timeout-refund");

    await expect(
      provider.recordRefund(refundContext, created.id, {
        method: "CASH",
        amountMinor: posted.outstandingMinor,
        reason: "合成退款故障注入",
        reasonCode: "REFUND",
      }),
    ).rejects.toMatchObject({ code: "ERPNEXT_BILLING_OUTCOME_UNKNOWN" });
    await expect(
      provider.recordRefund(refundContext, created.id, {
        method: "CASH",
        amountMinor: posted.outstandingMinor,
        reason: "合成退款故障注入",
        reasonCode: "REFUND",
      }),
    ).resolves.toMatchObject({
      settlementStatus: "UNPAID",
      refundedTotalMinor: posted.outstandingMinor,
    });

    const first = vi.mocked(writer.postRefund).mock.calls[0]?.[0];
    const replay = vi.mocked(writer.postRefund).mock.calls[1]?.[0];
    expect(replay).toMatchObject({
      sourceEventId: first?.sourceEventId,
      idempotencyKey: first?.idempotencyKey,
    });
  });

  it("rejects external confirmed payments until they have an ERP mapping", async () => {
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writerSpy(),
      mapping,
    );
    const created = await provider.createCharge(operationContext("create-3"), {
      businessDate: "2026-09-10",
      currency: "CNY",
      lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
    });
    await provider.postCharge(operationContext("post-3"), created.id);
    await expect(
      provider.recordPayment(operationContext("pay-3"), created.id, {
        method: "EXTERNAL_CONFIRMED",
        amountMinor: 100,
        externalChannel: "wechat",
        externalReference: "wx-1",
      }),
    ).rejects.toMatchObject({ code: "BILLING_ERP_CASH_ONLY" });
  });

  it("does not acknowledge expenses or a complete daily close without an ERP expense ledger", async () => {
    const writer = writerSpy();
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const context = operationContext("expense-unconfigured");
    const unavailable = {
      statusCode: 503,
      code: "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
    };

    await expect(
      provider.recordExpense(
        context,
        {
          businessDate: "2026-09-10",
          category: "COURIER",
          amountMinor: 2500,
          currency: "CNY",
          paymentMethod: "CASH",
          payee: "test payee",
          description: "test expense",
        },
        "doctor-1",
        "DOCTOR",
      ),
    ).rejects.toMatchObject(unavailable);
    await expect(
      provider.listExpenses(context, { date: "2026-09-10" }),
    ).rejects.toMatchObject(unavailable);
    await expect(
      provider.voidExpense(context, "exp-1", { reason: "test void" }),
    ).rejects.toMatchObject(unavailable);
    await expect(
      provider.getDailySummary(context, { date: "2026-09-10" }),
    ).rejects.toMatchObject(unavailable);
    expect(writer.queryDailyClose).not.toHaveBeenCalled();
  });

  it("records, lists, replays and voids expenses when ERP expense ledger is connected, and aggregates daily summary", async () => {
    const writer: ErpNextBillingWriter = {
      ...writerSpy(),
      postExpense: vi.fn().mockResolvedValue({
        outcome: "POSTED",
        kind: "EXPENSE_VOUCHER",
        erpDocumentId: "JV-0001",
        paidMinor: 2500,
        grandTotalMinor: 2500,
      }),
      queryExpense: vi.fn().mockResolvedValue({
        outcome: "POSTED",
        kind: "EXPENSE_VOUCHER",
        erpDocumentId: "JV-0001",
      }),
      voidExpense: vi.fn().mockResolvedValue({
        outcome: "POSTED",
        kind: "EXPENSE_VOUCHER",
        erpDocumentId: "JV-0001",
      }),
      queryDailyClose: vi.fn().mockResolvedValue({
        outcome: "READY",
        businessDate: "2026-09-10",
        clinicTimezone: "Asia/Shanghai",
        currency: "CNY",
        dailyCloseContractVersion: "aci0293-daily-close-v2",
        postedChargeTotalMinor: 10000,
        postedChargeCount: 1,
        voidedChargeCount: 0,
        voidedChargeTotalMinor: 0,
        receivedTotalMinor: 8000,
        outstandingTotalMinor: 2000,
        refundTotalMinor: 0,
        varianceMinor: 0,
        varianceAdjusted: false,
        cashReceivedMinor: 8000,
        cashRefundMinor: 0,
        cashExpenseMinor: 2500,
        netCashDrawerMinor: 5500,
        byPaymentMethod: [
          {
            method: "CASH",
            receivedMinor: 8000,
            refundMinor: 0,
            netMinor: 8000,
          },
          {
            method: "EXTERNAL_CONFIRMED",
            receivedMinor: 0,
            refundMinor: 0,
            netMinor: 0,
          },
        ],
        byServiceItem: [],
      }),
    };
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const context = operationContext("expense-success");
    const expense = await provider.recordExpense(
      context,
      {
        businessDate: "2026-09-10",
        category: "COURIER",
        amountMinor: 2500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "顺丰速运",
        description: "化验样本寄递",
      },
      "doctor-1",
      "DOCTOR",
    );
    expect(expense.id).toMatch(/^exp-/);
    expect(expense.status).toBe("RECORDED");
    expect(writer.postExpense).toHaveBeenCalledTimes(1);

    // Idempotent replay
    const replayed = await provider.recordExpense(
      context,
      {
        businessDate: "2026-09-10",
        category: "COURIER",
        amountMinor: 2500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "顺丰速运",
        description: "化验样本寄递",
      },
      "doctor-1",
      "DOCTOR",
    );
    expect(replayed.id).toBe(expense.id);
    expect(writer.postExpense).toHaveBeenCalledTimes(1);

    // List expenses
    const list = await provider.listExpenses(context, { date: "2026-09-10" });
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(expense.id);

    // Daily summary aggregates expenses into cash drawer
    const summary = await provider.getDailySummary(context, {
      date: "2026-09-10",
    });
    expect(summary.expenseTotalMinor).toBe(2500);
    expect(summary.netCashDrawerMinor).toBe(5500); // 8000 - 0 - 2500
    expect(
      await new BillingProviderReconciliationGateway(
        provider,
      ).getReconciliationSummary(context, "2026-09-10"),
    ).toEqual({
      varianceMinor: 0,
      postedChargeCount: 1,
      netCashDrawerMinor: 5500,
    });
    const cashRow = summary.byPaymentMethod.find((r) => r.method === "CASH");
    expect(cashRow?.expenseMinor).toBe(2500);
    expect(cashRow?.netMinor).toBe(5500);

    // Void expense
    const voidContext = operationContext("expense-void");
    const voided = await provider.voidExpense(voidContext, expense.id, {
      reason: "录入错误",
    });
    expect(voided.status).toBe("VOIDED");
    expect(writer.voidExpense).toHaveBeenCalledTimes(1);
  });

  it("does not persist an expense when ERP postExpense outcome is unknown", async () => {
    const writer: ErpNextBillingWriter = {
      ...writerSpy(),
      postExpense: vi.fn().mockResolvedValue({
        outcome: "UNKNOWN",
        kind: "EXPENSE_VOUCHER",
      }),
    };
    const store = new MemoryChargeStore();
    const provider = new DurableErpBillingProvider(
      store,
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const context = operationContext("expense-unknown");
    await expect(
      provider.recordExpense(
        context,
        {
          businessDate: "2026-09-10",
          category: "COURIER",
          amountMinor: 2500,
          currency: "CNY",
          paymentMethod: "CASH",
          payee: "顺丰速运",
          description: "化验样本寄递",
        },
        "doctor-1",
        "DOCTOR",
      ),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "BILLING_WRITE_OUTCOME_UNKNOWN",
    });
    expect(await store.listExpensesByClinic()).toHaveLength(0);
  });

  it("keeps the writer idempotency key stable across UNKNOWN expense retries", async () => {
    // VR-029303 修复 #1：同一客户端操作键重试时，写入器幂等键必须稳定，
    // 否则 ERP 侧预检（find by writer key）无法识别重试，导致重复记账。
    const postExpense = vi.fn().mockResolvedValue({
      outcome: "UNKNOWN",
      kind: "EXPENSE_VOUCHER",
    });
    const writer: ErpNextBillingWriter = { ...writerSpy(), postExpense };
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const expenseInput = {
      businessDate: "2026-09-10",
      category: "COURIER",
      amountMinor: 2500,
      currency: "CNY",
      paymentMethod: "CASH",
      payee: "顺丰速运",
      description: "化验样本寄递",
    };

    const attempt = () =>
      provider.recordExpense(
        operationContext("expense-unknown-retry"),
        expenseInput,
        "doctor-1",
        "DOCTOR",
      );
    const first = await attempt().catch((error: unknown) => error);
    const second = await attempt().catch((error: unknown) => error);

    expect(first).toMatchObject({
      statusCode: 503,
      code: "BILLING_WRITE_OUTCOME_UNKNOWN",
    });
    expect(second).toMatchObject({
      statusCode: 503,
      code: "BILLING_WRITE_OUTCOME_UNKNOWN",
    });
    // 两次重试必须携带相同的写入器幂等键（含稳定支出单号）
    expect(postExpense).toHaveBeenCalledTimes(2);
    const firstKey = postExpense.mock.calls[0]?.[0]?.idempotencyKey;
    const secondKey = postExpense.mock.calls[1]?.[0]?.idempotencyKey;
    expect(firstKey).toMatch(/^chg-exp-/);
    expect(secondKey).toBe(firstKey);
    // 错误信息必须携带账目写入键（ERP 侧操作键），供只读核对使用
    expect(String((first as { message?: string }).message ?? "")).toContain(
      "ERP 侧操作键",
    );
  });

  it("reconciles an expense by operation key against the ERP writer", async () => {
    // VR-029303 修复 #6：按原操作键只读核对支出写入状态。
    const queryExpense = vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "JV-0099",
      paidMinor: 2500,
      grandTotalMinor: 2500,
    });
    const writer: ErpNextBillingWriter = { ...writerSpy(), queryExpense };
    const provider = new DurableErpBillingProvider(
      new MemoryChargeStore(),
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );
    const result = await provider.reconcileExpenseByOperationKey(
      operationContext("expense-reconcile"),
      "op-key-1",
    );
    expect(result.status).toBe("ERP_POSTED");
    expect(result).toMatchObject({
      clientKey: "op-key-1",
      erpDocumentId: "JV-0099",
    });
    // 写入器幂等键必须稳定且派生自同一客户端操作键
    const writerKey = queryExpense.mock.calls[0]?.[0]?.idempotencyKey;
    expect(writerKey).toMatch(/^chg-exp-/);
    queryExpense.mockResolvedValueOnce(undefined);
    const unknown = await provider.reconcileExpenseByOperationKey(
      operationContext("op-key-2"),
      "op-key-2",
    );
    expect(unknown.status).toBe("NOT_FOUND");
  });
});
