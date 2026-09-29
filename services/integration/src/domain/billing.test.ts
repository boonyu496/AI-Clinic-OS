import { describe, expect, it } from "vitest";
import {
  allocateLineAmountMinor,
  applyPayment,
  applyRefund,
  assembleDraftCharge,
  assembleExpense,
  assembleOpeningReceivableCharge,
  aggregateDailySummary,
  billingCopy,
  BillingRuleError,
  postDraftCharge,
  summarizeEncounterBilling,
  voidChargeRecord,
  voidExpenseRecord,
  toBillableServiceItem,
  type ErpItemPriceSnapshot,
} from "./billing.js";

const consultation: ErpItemPriceSnapshot = {
  serviceItemId: "consultation",
  erpItemCode: "ITEM-CONSULT",
  code: "CONSULT",
  displayName: "普通门诊",
  active: true,
  currency: "CNY",
  unitAmountMinor: 3000,
  priceListName: "SYNTHETIC_TEST_ONLY",
  priceListVersion: "aci0129-erpnext-item-price-v1",
  validFrom: "2026-01-01",
};

const injection: ErpItemPriceSnapshot = {
  serviceItemId: "injection",
  erpItemCode: "ITEM-INJ",
  code: "INJ",
  displayName: "肌肉注射",
  active: true,
  currency: "CNY",
  unitAmountMinor: 5000,
  priceListName: "SYNTHETIC_TEST_ONLY",
  priceListVersion: "aci0129-erpnext-item-price-v1",
  validFrom: "2026-01-01",
};

function draft(overrides: Partial<ErpItemPriceSnapshot>[] = []) {
  return assembleDraftCharge({
    chargeId: "charge-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    businessDate: "2026-09-08",
    currency: "CNY",
    createInput: {
      businessDate: "2026-09-08",
      currency: "CNY",
      lines: [
        { serviceItemId: "consultation", quantityDecimal: "1" },
        { serviceItemId: "injection", quantityDecimal: "2" },
      ],
    },
    prices: overrides.length > 0 ? overrides : [consultation, injection],
    sourceOperationId: "billing:op-1",
    correlationId: "corr-1",
    providerReference: "memory:billing",
  });
}

describe("billing money and price snapshot", () => {
  it("summarizes only visit charges bound to the requested encounter", () => {
    const encounterDraft = { ...draft(), encounterId: "encounter-1" };
    const otherEncounter = {
      ...draft(),
      id: "charge-2",
      encounterId: "encounter-2",
    };

    expect(summarizeEncounterBilling("encounter-1", [])).toEqual({
      encounterId: "encounter-1",
      status: "NOT_STARTED",
      chargeCount: 0,
    });
    expect(
      summarizeEncounterBilling("encounter-1", [
        encounterDraft,
        otherEncounter,
      ]),
    ).toEqual({
      encounterId: "encounter-1",
      status: "DRAFT",
      chargeCount: 1,
    });

    const posted = postDraftCharge(encounterDraft);
    expect(summarizeEncounterBilling("encounter-1", [posted]).status).toBe(
      "PAYMENT_DUE",
    );
    const paid = applyPayment(posted, {
      paymentId: "pay-status",
      method: "CASH",
      amountMinor: posted.outstandingMinor,
      receivedAt: "2026-09-08T02:10:00.000Z",
      sourceOperationId: "billing:pay-status",
      correlationId: "corr-pay-status",
    });
    expect(summarizeEncounterBilling("encounter-1", [paid]).status).toBe(
      "PAID",
    );
    const voided = voidChargeRecord(
      encounterDraft,
      {
        reason: "synthetic void",
        reasonCode: "VOID",
      },
      "2026-09-08T02:20:00.000Z",
    );
    expect(summarizeEncounterBilling("encounter-1", [voided]).status).toBe(
      "VOIDED",
    );
  });

  it("computes exact minor-unit line amounts without floating point", () => {
    expect(allocateLineAmountMinor("1", 3000)).toBe(3000);
    expect(allocateLineAmountMinor("2", 3000)).toBe(6000);
    expect(allocateLineAmountMinor("0.5", 3000)).toBe(1500);
  });

  it("refuses inexact minor-unit products instead of rounding", () => {
    expect(() => allocateLineAmountMinor("0.333", 100)).toThrow(
      BillingRuleError,
    );
    try {
      allocateLineAmountMinor("0.333", 100);
    } catch (error) {
      expect(error).toMatchObject({ code: "BILLING_LINE_AMOUNT_NOT_EXACT" });
    }
  });

  it("snapshots ERP item prices onto a draft charge and leaves it unposted", () => {
    const charge = draft();
    expect(charge.status).toBe("DRAFT");
    expect(charge.settlementStatus).toBe("DRAFT_UNPOSTED");
    expect(charge.chargeTotalMinor).toBe(13000);
    expect(charge.postedChargeTotalMinor).toBe(0);
    expect(charge.paidTotalMinor).toBe(0);
    expect(charge.outstandingMinor).toBe(13000);
    expect(charge.lines[0]).toMatchObject({
      unitAmountMinor: 3000,
      lineAmountMinor: 3000,
      priceSource: "ERPNEXT_ITEM_PRICE",
      erpItemCode: "ITEM-CONSULT",
    });
    expect(charge.lines[1]?.lineAmountMinor).toBe(10000);
  });

  it("fails closed when the ERP price is missing, inactive, or the wrong currency", () => {
    expect(() =>
      assembleDraftCharge({
        chargeId: "charge-1",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-08",
        currency: "CNY",
        createInput: {
          businessDate: "2026-09-08",
          currency: "CNY",
          lines: [{ serviceItemId: "unknown", quantityDecimal: "1" }],
        },
        prices: [consultation],
        sourceOperationId: "billing:op-1",
        correlationId: "corr-1",
        providerReference: "memory:billing",
      }),
    ).toThrow(/未找到有效 ERP 价目/);

    expect(() =>
      draft([{ ...consultation, active: false }, injection]),
    ).toThrow(/已停用/);

    expect(() =>
      draft([{ ...consultation, currency: "USD" }, injection]),
    ).toThrow(/币种不一致/);
  });

  it("posts a draft then records full and partial payments with outstanding", () => {
    const posted = postDraftCharge(draft());
    expect(posted.status).toBe("POSTED");
    expect(posted.settlementStatus).toBe("UNPAID");
    expect(posted.postedChargeTotalMinor).toBe(13000);
    expect(posted.outstandingMinor).toBe(13000);

    const partial = applyPayment(posted, {
      paymentId: "pay-1",
      method: "CASH",
      amountMinor: 5000,
      receivedAt: "2026-09-08T02:00:00.000Z",
      sourceOperationId: "billing:pay-1",
      correlationId: "corr-pay-1",
    });
    expect(partial.settlementStatus).toBe("PARTIALLY_PAID");
    expect(partial.paidTotalMinor).toBe(5000);
    expect(partial.outstandingMinor).toBe(8000);

    const paid = applyPayment(partial, {
      paymentId: "pay-2",
      method: "EXTERNAL_CONFIRMED",
      amountMinor: 8000,
      receivedAt: "2026-09-08T02:05:00.000Z",
      externalChannel: "POS",
      externalReference: "ext-88",
      sourceOperationId: "billing:pay-2",
      correlationId: "corr-pay-2",
    });
    expect(paid.settlementStatus).toBe("PAID");
    expect(paid.outstandingMinor).toBe(0);
    expect(paid.payments).toHaveLength(2);
  });

  it("refuses payment on drafts and overpay, and voids or refunds without deleting history", () => {
    const charge = draft();
    expect(() =>
      applyPayment(charge, {
        paymentId: "pay-1",
        method: "CASH",
        amountMinor: 100,
        receivedAt: "2026-09-08T02:00:00.000Z",
        sourceOperationId: "billing:pay-1",
        correlationId: "corr-pay-1",
      }),
    ).toThrow(billingCopy.draftCannotPay);

    const posted = postDraftCharge(charge);
    expect(() =>
      applyPayment(posted, {
        paymentId: "pay-1",
        method: "CASH",
        amountMinor: 13001,
        receivedAt: "2026-09-08T02:00:00.000Z",
        sourceOperationId: "billing:pay-1",
        correlationId: "corr-pay-1",
      }),
    ).toThrow(billingCopy.overpay);

    expect(() =>
      voidChargeRecord(
        applyPayment(posted, {
          paymentId: "pay-1",
          method: "CASH",
          amountMinor: 3000,
          receivedAt: "2026-09-08T02:00:00.000Z",
          sourceOperationId: "billing:pay-1",
          correlationId: "corr-pay-1",
        }),
        { reason: "仍有收款", reasonCode: "VOID" },
        "2026-09-08T03:00:00.000Z",
      ),
    ).toThrow(billingCopy.voidRequiresFullRefund);

    const paid = applyPayment(posted, {
      paymentId: "pay-1",
      method: "CASH",
      amountMinor: 5000,
      receivedAt: "2026-09-08T02:00:00.000Z",
      sourceOperationId: "billing:pay-1",
      correlationId: "corr-pay-1",
    });
    const refunded = applyRefund(paid, {
      refundId: "ref-1",
      method: "CASH",
      amountMinor: 2000,
      reason: "部分退款",
      reasonCode: "REFUND",
      refundedAt: "2026-09-08T03:00:00.000Z",
      sourceOperationId: "billing:ref-1",
      correlationId: "corr-ref-1",
    });
    expect(refunded.paidTotalMinor).toBe(3000);
    expect(refunded.refundedTotalMinor).toBe(2000);
    expect(refunded.outstandingMinor).toBe(10000);
    expect(refunded.payments).toHaveLength(1);

    const unpaid = postDraftCharge(draft());
    const voided = voidChargeRecord(
      unpaid,
      { reason: "误开", reasonCode: "VOID" },
      "2026-09-08T04:00:00.000Z",
    );
    expect(voided.status).toBe("VOIDED");
    expect(voided.voidReason).toBe("误开");
    expect(voided.lines).toHaveLength(2);

    const summary = aggregateDailySummary({
      businessDate: "2026-09-08",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [refunded, voided],
    });
    expect(summary.postedChargeCount).toBe(1);
    expect(summary.receivedTotalMinor).toBe(3000);
    expect(summary.refundTotalMinor).toBe(2000);
    expect(summary.voidedChargeCount).toBe(1);
    expect(summary.varianceMinor).toBe(0);
    expect(summary.varianceAdjusted).toBe(false);
  });

  it("exposes catalog items from price snapshots without inventing amounts", () => {
    const item = toBillableServiceItem(consultation);
    expect(item.defaultUnitAmountMinor).toBe(3000);
    expect(item.providerReference).toContain("erpnext:item-price");
  });

  it("imports opening receivables as posted history without Item Price", () => {
    const charge = assembleOpeningReceivableCharge({
      chargeId: "oar-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      importInput: {
        sourceSystem: "LEGACY_HIS",
        sourceId: "ar-9",
        amountMinor: 1200,
        currency: "CNY",
        businessDate: "2026-09-01",
      },
      sourceOperationId: "op-1",
      correlationId: "corr-1",
    });
    expect(charge.origin).toBe("OPENING_RECEIVABLE");
    expect(charge.status).toBe("POSTED");
    expect(charge.settlementStatus).toBe("UNPAID");
    expect(charge.lines[0]?.priceSource).toBe("OPENING_RECEIVABLE_IMPORT");
    expect(charge.priceSourceContractVersion).toBe(
      "aci0132-opening-receivable-v1",
    );
  });

  it("supports patientId and creditNote on draft charges", () => {
    const charge = assembleDraftCharge({
      chargeId: "charge-credit-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      currency: "CNY",
      createInput: {
        businessDate: "2026-09-08",
        currency: "CNY",
        patientId: "patient-100",
        creditNote: "熟人挂账，约定下周复诊时结清",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      },
      prices: [consultation],
      sourceOperationId: "billing:op-credit",
      correlationId: "corr-credit",
      providerReference: "memory:billing",
    });
    expect(charge.patientId).toBe("patient-100");
    expect(charge.creditNote).toBe("熟人挂账，约定下周复诊时结清");
    expect(charge.outstandingMinor).toBe(3000);
  });

  it("records and voids daily clinic expenses with exact reason and audit metadata", () => {
    const expense = assembleExpense({
      expenseId: "exp-1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-08",
        category: "OFFICE_SUPPLIES",
        amountMinor: 4500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "晨光文具",
        description: "门诊处方纸与打印机色带采购",
      },
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      sourceOperationId: "billing:op-exp-1",
      correlationId: "corr-exp-1",
    });

    expect(expense.id).toBe("exp-1");
    expect(expense.category).toBe("OFFICE_SUPPLIES");
    expect(expense.amountMinor).toBe(4500);
    expect(expense.status).toBe("RECORDED");
    expect(expense.payee).toBe("晨光文具");

    // Voiding
    const voided = voidExpenseRecord(
      expense,
      { reason: "开票金额有误，重开" },
      "2026-09-08T10:00:00.000Z",
    );
    expect(voided.status).toBe("VOIDED");
    expect(voided.voidReason).toBe("开票金额有误，重开");
    expect(voided.voidedAt).toBe("2026-09-08T10:00:00.000Z");

    // Cannot void again
    expect(() =>
      voidExpenseRecord(
        voided,
        { reason: "再次作废" },
        "2026-09-08T10:05:00.000Z",
      ),
    ).toThrowError(BillingRuleError);

    // Empty reason rejected
    expect(() =>
      voidExpenseRecord(expense, { reason: "   " }, "2026-09-08T10:05:00.000Z"),
    ).toThrowError(BillingRuleError);
  });

  it("aggregates daily summary including expenses and cash drawer balance", () => {
    // 1 posted charge: 3000 + 10000 = 13000
    const charge = postDraftCharge(draft());
    // Pay cash 10000 (partial payment, 3000 outstanding credit)
    const paidCharge = applyPayment(charge, {
      paymentId: "pay-1",
      method: "CASH",
      amountMinor: 10000,
      receivedAt: "2026-09-08T03:00:00.000Z",
      sourceOperationId: "op-pay",
      correlationId: "corr-pay",
    });
    // Refund cash 2000
    const refundedCharge = applyRefund(paidCharge, {
      refundId: "ref-1",
      method: "CASH",
      amountMinor: 2000,
      reason: "减少注射次数退款",
      reasonCode: "REFUND",
      refundedAt: "2026-09-08T04:00:00.000Z",
      sourceOperationId: "op-ref",
      correlationId: "corr-ref",
    });

    // 2 expenses: 1 cash 1500 (active), 1 cash 500 (voided)
    const activeExpense = assembleExpense({
      expenseId: "exp-active",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-08",
        category: "UTILITIES",
        amountMinor: 1500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "顺丰快递",
        description: "检验标本急送快递费",
      },
      actorId: "nurse-1",
      actorRole: "NURSE",
      sourceOperationId: "op-exp-active",
      correlationId: "corr-exp-active",
      recordedAt: "2026-09-08T03:00:00.000Z",
    });

    const voidedExpense = voidExpenseRecord(
      assembleExpense({
        expenseId: "exp-voided",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        createInput: {
          businessDate: "2026-09-08",
          category: "MISCELLANEOUS",
          amountMinor: 500,
          currency: "CNY",
          paymentMethod: "CASH",
          payee: "保洁",
          description: "误录入",
        },
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        sourceOperationId: "op-exp-void",
        correlationId: "corr-exp-void",
      }),
      { reason: "重复录入作废" },
      "2026-09-08T05:00:00.000Z",
    );

    const summary = aggregateDailySummary({
      businessDate: "2026-09-08",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [refundedCharge],
      expenses: [activeExpense, voidedExpense],
    });

    // Charge stats
    expect(summary.postedChargeTotalMinor).toBe(13000);
    expect(summary.receivedTotalMinor).toBe(8000); // 10000 - 2000
    expect(summary.refundTotalMinor).toBe(2000);
    expect(summary.outstandingTotalMinor).toBe(5000); // 13000 - 8000
    expect(summary.varianceMinor).toBe(0);

    // Expense stats
    expect(summary.expenseTotalMinor).toBe(1500); // only active expense
    // Cash drawer net = cash received (8000) - cash expense (1500) = 6500
    expect(summary.netCashDrawerMinor).toBe(6500);

    // By category
    const utilitiesCategory = summary.byExpenseCategory.find(
      (c) => c.category === "UTILITIES",
    );
    expect(utilitiesCategory?.totalMinor).toBe(1500);
    expect(utilitiesCategory?.count).toBe(1);

    const miscCategory = summary.byExpenseCategory.find(
      (c) => c.category === "MISCELLANEOUS",
    );
    expect(miscCategory?.totalMinor).toBe(0);
    expect(miscCategory?.count).toBe(0);
  });

  it("strictly separates Asia/Shanghai cross-midnight business dates for daily aggregation", () => {
    // 2026-09-28 23:59:59 CST (UTC 2026-09-28T15:59:59.000Z) -> businessDate: 2026-09-28
    const day1Expense = assembleExpense({
      expenseId: "exp-day1",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-28",
        category: "OFFICE_SUPPLIES",
        amountMinor: 2000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "老周五金",
        description: "28日夜班采购灯泡",
      },
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      sourceOperationId: "op-day1",
      correlationId: "corr-day1",
      recordedAt: "2026-09-28T15:59:59.000Z",
    });

    // 2026-09-29 00:00:01 CST (UTC 2026-09-28T16:00:01.000Z) -> businessDate: 2026-09-29
    const day2Expense = assembleExpense({
      expenseId: "exp-day2",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-29",
        category: "MEDICAL_SUPPLIES",
        amountMinor: 5000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "卫材仓库",
        description: "29日清晨领用纱布耗材",
      },
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      sourceOperationId: "op-day2",
      correlationId: "corr-day2",
      recordedAt: "2026-09-28T16:00:01.000Z",
    });

    const summaryDay1 = aggregateDailySummary({
      businessDate: "2026-09-28",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [],
      expenses: [day1Expense],
    });
    expect(summaryDay1.businessDate).toBe("2026-09-28");
    expect(summaryDay1.expenseTotalMinor).toBe(2000);
    expect(summaryDay1.netCashDrawerMinor).toBe(-2000);

    const summaryDay2 = aggregateDailySummary({
      businessDate: "2026-09-29",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [],
      expenses: [day2Expense],
    });
    expect(summaryDay2.businessDate).toBe("2026-09-29");
    expect(summaryDay2.expenseTotalMinor).toBe(5000);
    expect(summaryDay2.netCashDrawerMinor).toBe(-5000);
  });

  it("reconciles cross-day collections: ADR-019 Addendum 01 dual horizon orthogonal alignment", () => {
    // 1. Charge created on 2026-09-08 (13000 minor)
    const charge0908 = postDraftCharge(draft());

    // 2. Patient comes on 2026-09-09 to make a partial cash payment of 5000 minor
    const paid0909 = applyPayment(charge0908, {
      paymentId: "pay-cross-day",
      method: "CASH",
      amountMinor: 5000,
      receivedAt: "2026-09-09T02:30:00.000Z", // 10:30 CST on Sept 9
      sourceOperationId: "op-cross-pay",
      correlationId: "corr-cross-pay",
    });

    // 3. On 2026-09-09, clinic also records a cash expense of 1000 minor
    const expense0909 = assembleExpense({
      expenseId: "exp-0909",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-09",
        category: "COURIER",
        amountMinor: 1000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "同城急送",
        description: "标本送检",
      },
      actorId: "nurse-1",
      actorRole: "NURSE",
      sourceOperationId: "op-exp-0909",
      correlationId: "corr-exp-0909",
      recordedAt: "2026-09-09T03:00:00.000Z",
    });

    // Query 2026-09-08 close summary:
    const close0908 = aggregateDailySummary({
      businessDate: "2026-09-08",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [paid0909],
      expenses: [expense0909],
    });

    // Dimension 1 (Accrual): reflects charge created on 2026-09-08
    expect(close0908.postedChargeTotalMinor).toBe(13000);
    expect(close0908.postedChargeCount).toBe(1);
    expect(close0908.receivedTotalMinor).toBe(5000); // cumulative paid on the charge
    expect(close0908.outstandingTotalMinor).toBe(8000);
    expect(close0908.varianceMinor).toBe(0);

    // Dimension 2 (Cash Flow on 2026-09-08): No cash flowed on Sept 8!
    expect(close0908.netCashDrawerMinor).toBe(0);
    const sept8CashRow = close0908.byPaymentMethod.find(
      (r) => r.method === "CASH",
    );
    expect(sept8CashRow?.receivedMinor).toBe(0);
    expect(sept8CashRow?.expenseMinor).toBe(0);
    expect(close0908.expenseTotalMinor).toBe(0);

    // Query 2026-09-09 close summary:
    const close0909 = aggregateDailySummary({
      businessDate: "2026-09-09",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [paid0909],
      expenses: [expense0909],
    });

    // Dimension 1 (Accrual): No charges were created on 2026-09-09
    expect(close0909.postedChargeTotalMinor).toBe(0);
    expect(close0909.postedChargeCount).toBe(0);
    expect(close0909.receivedTotalMinor).toBe(0);
    expect(close0909.outstandingTotalMinor).toBe(0);

    // Dimension 2 (Cash Flow on 2026-09-09): Cash payment of 5000 arrived today, expense of 1000 paid today!
    const sept9CashRow = close0909.byPaymentMethod.find(
      (r) => r.method === "CASH",
    );
    expect(sept9CashRow?.receivedMinor).toBe(5000);
    expect(sept9CashRow?.expenseMinor).toBe(1000);
    expect(sept9CashRow?.netMinor).toBe(4000);
    expect(close0909.netCashDrawerMinor).toBe(4000); // 5000 in - 1000 out
    expect(close0909.expenseTotalMinor).toBe(1000);
  });

  it("strictly aligns cash drawer net change with physical cash flow timestamps (recordedAt) ignoring mismatched businessDate", () => {
    // Expense recorded on 2026-09-09 with historical businessDate 2026-09-08
    const delayedExpense = assembleExpense({
      expenseId: "exp-delayed",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      createInput: {
        businessDate: "2026-09-08",
        category: "OFFICE_SUPPLIES",
        amountMinor: 3000,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "晨光文具",
        description: "补录昨日文具发票",
      },
      actorId: "nurse-1",
      actorRole: "NURSE",
      sourceOperationId: "op-exp-delayed",
      correlationId: "corr-exp-delayed",
      recordedAt: "2026-09-09T02:00:00.000Z", // Physically paid out on Sept 9
    });

    // On 2026-09-08 close summary: no cash actually moved from cash drawer
    const close0908 = aggregateDailySummary({
      businessDate: "2026-09-08",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [],
      expenses: [delayedExpense],
    });
    expect(close0908.expenseTotalMinor).toBe(0);
    expect(close0908.netCashDrawerMinor).toBe(0);

    // On 2026-09-09 close summary: cash left the cash drawer on Sept 9
    const close0909 = aggregateDailySummary({
      businessDate: "2026-09-09",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      charges: [],
      expenses: [delayedExpense],
    });
    expect(close0909.expenseTotalMinor).toBe(3000);
    expect(close0909.netCashDrawerMinor).toBe(-3000);
  });
});
