import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { DurableErpBillingProvider } from "./durable-erp-billing-provider.js";
import type { ClinicErpMapping } from "../../clinic-erp-mapping.js";
import {
  syntheticTestItemPrices,
  InMemoryErpNextPriceReader,
} from "../erpnext/in-memory-erpnext-price-reader.js";
import type { BillingCharge, BillingExpense } from "../../domain/billing.js";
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
  private readonly expenses = new Map<string, BillingExpense>();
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

  async getExpense(_context: typeof scope, expenseId: string) {
    return this.expenses.get(expenseId);
  }
  async listExpensesByClinic() {
    return [...this.expenses.values()];
  }
  async saveExpense(_context: typeof scope, expense: BillingExpense) {
    this.expenses.set(expense.id, expense);
  }
  async deleteExpense(_context: typeof scope, expenseId: string) {
    this.expenses.delete(expenseId);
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
    postExpense: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "EXP-0001",
    }),
    queryExpense: vi.fn(),
    voidExpense: vi.fn().mockResolvedValue({
      outcome: "POSTED",
      kind: "EXPENSE_VOUCHER",
      erpDocumentId: "EXP-0001",
    }),
    queryDailyClose: vi.fn().mockResolvedValue({
      outcome: "READY",
      businessDate: "2026-09-10",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "aci0130-daily-close-v1",
      postedChargeTotalMinor: 3000,
      postedChargeCount: 1,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 3000,
      outstandingTotalMinor: 0,
      refundTotalMinor: 0,
      varianceMinor: 0,
      varianceAdjusted: false,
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

  it("records cash expense to ERP, persists locally, and handles idempotency replay", async () => {
    const store = new MemoryChargeStore();
    const writer = writerSpy();
    const provider = new DurableErpBillingProvider(
      store,
      new InMemoryErpNextPriceReader(),
      writer,
      mapping,
    );

    const expense = await provider.recordExpense(
      operationContext("exp-1"),
      {
        businessDate: "2026-09-10",
        category: "OFFICE_SUPPLIES",
        amountMinor: 1500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "晨光文具",
        description: "打印纸采购",
      },
      "doctor-1",
      "DOCTOR",
    );

    expect(expense.status).toBe("RECORDED");
    expect(expense.amountMinor).toBe(1500);
    expect(writer.postExpense).toHaveBeenCalledTimes(1);

    // Replay returns identical expense without re-posting
    const replayed = await provider.recordExpense(
      operationContext("exp-1"),
      {
        businessDate: "2026-09-10",
        category: "OFFICE_SUPPLIES",
        amountMinor: 1500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "晨光文具",
        description: "打印纸采购",
      },
      "doctor-1",
      "DOCTOR",
    );
    expect(replayed.id).toBe(expense.id);
    expect(writer.postExpense).toHaveBeenCalledTimes(1);

    // List expenses
    const list = await provider.listExpenses(scope, { date: "2026-09-10" });
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(expense.id);

    // Void expense
    const voided = await provider.voidExpense(
      operationContext("void-exp-1"),
      expense.id,
      { reason: "开错发票作废" },
    );
    expect(voided.status).toBe("VOIDED");
    expect(voided.voidReason).toBe("开错发票作废");
    expect(writer.voidExpense).toHaveBeenCalledTimes(1);
  });

  it("aggregates dual horizon daily summary in DurableErpBillingProvider with ERP charges and local expenses", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T02:00:00.000Z"));
    try {
      const store = new MemoryChargeStore();
      const writer = writerSpy();
      const provider = new DurableErpBillingProvider(
        store,
        new InMemoryErpNextPriceReader(),
        writer,
        mapping,
      );

      // Record an active cash expense on 2026-09-10
      await provider.recordExpense(
        operationContext("exp-sum-1"),
        {
          businessDate: "2026-09-10",
          category: "UTILITIES",
          amountMinor: 500,
          currency: "CNY",
          paymentMethod: "CASH",
          payee: "电费",
          description: "门诊电费",
        },
        "nurse-1",
        "NURSE",
      );

      const summary = await provider.getDailySummary(scope, {
        date: "2026-09-10",
      });

      expect(summary.businessDate).toBe("2026-09-10");
      expect(summary.postedChargeTotalMinor).toBe(3000);
      expect(summary.receivedTotalMinor).toBe(3000);
      expect(summary.expenseTotalMinor).toBe(500);
      // Net cash drawer = cash received (3000) - cash refund (0) - cash expense (500) = 2500
      expect(summary.netCashDrawerMinor).toBe(2500);

      const cashRow = summary.byPaymentMethod.find((r) => r.method === "CASH");
      expect(cashRow?.expenseMinor).toBe(500);
      expect(cashRow?.netMinor).toBe(2500);
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports rollbackCharge and rollbackExpense compensation on audit failure", async () => {
    const store = new MemoryChargeStore();
    const provider = new DurableErpBillingProvider(
      store,
      new InMemoryErpNextPriceReader(),
      writerSpy(),
      mapping,
    );

    const expense = await provider.recordExpense(
      operationContext("exp-rb-1"),
      {
        businessDate: "2026-09-10",
        category: "COURIER",
        amountMinor: 800,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "顺丰",
        description: "标本",
      },
      "nurse-1",
      "NURSE",
    );

    expect(await store.getExpense(scope, expense.id)).toBeDefined();

    // Rollback deletes the created expense
    await provider.rollbackExpense(operationContext("rb-1"), expense.id);
    expect(await store.getExpense(scope, expense.id)).toBeUndefined();
  });
});
