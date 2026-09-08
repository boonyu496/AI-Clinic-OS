import { describe, expect, it } from "vitest";
import {
  allocateLineAmountMinor,
  applyPayment,
  assembleDraftCharge,
  billingCopy,
  BillingRuleError,
  postDraftCharge,
  rejectVoidAndDailyClose,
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

  it("refuses payment on drafts, overpay, and void/daily-close", () => {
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

    expect(() => rejectVoidAndDailyClose()).toThrow(billingCopy.voidNotInScope);
  });

  it("exposes catalog items from price snapshots without inventing amounts", () => {
    const item = toBillableServiceItem(consultation);
    expect(item.defaultUnitAmountMinor).toBe(3000);
    expect(item.providerReference).toContain("erpnext:item-price");
  });
});
