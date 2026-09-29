import { z } from "zod";
import {
  addDecimalStrings,
  compareDecimalStrings,
  multiplyDecimalStrings,
} from "./inventory-batch-read-model.js";

const entityIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/);
const minorAmountSchema = z.number().int().safe().min(0);
const quantityDecimalSchema = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/);

export const billingPriceSourceContractVersion =
  "aci0129-erpnext-item-price-v1" as const;
export const billingDailyCloseContractVersionV1 =
  "aci0130-daily-close-v1" as const;
export const billingDailyCloseContractVersionV2 =
  "aci0293-daily-close-v2" as const;
export const billingDailyCloseContractVersion =
  billingDailyCloseContractVersionV2;
export const openingReceivableContractVersion =
  "aci0132-opening-receivable-v1" as const;
export const openingReceivableServiceItemId = "opening-receivable" as const;
export const billingClinicTimezone = "Asia/Shanghai" as const;

export const billingChargeStatuses = ["DRAFT", "POSTED", "VOIDED"] as const;
export const billingChargeStatusSchema = z.enum(billingChargeStatuses);

export const billingSettlementStatuses = [
  "DRAFT_UNPOSTED",
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "VOIDED",
] as const;
export const billingSettlementStatusSchema = z.enum(billingSettlementStatuses);

export const billingPaymentMethods = ["CASH", "EXTERNAL_CONFIRMED"] as const;
export const billingPaymentMethodSchema = z.enum(billingPaymentMethods);

export const encounterBillingStatuses = [
  "NOT_STARTED",
  "DRAFT",
  "PAYMENT_DUE",
  "PAID",
  "VOIDED",
] as const;

export type EncounterBillingStatus = {
  encounterId: string;
  status: (typeof encounterBillingStatuses)[number];
  chargeCount: number;
};

export const billingCopy = {
  createAction: "创建收费单",
  postAction: "过账收费单",
  payAction: "登记付款",
  voidAction: "作废收费单",
  refundAction: "登记退款",
  dailySummaryLabel: "日结汇总",
  outstandingLabel: "欠款",
  paidLabel: "已收",
  totalLabel: "应收",
  refundLabel: "退款",
  varianceLabel: "差异",
  priceSource: "价目来自 ERPNext Item Price 快照，不能手填单价。",
  notALedger: "收费单是经营记录视图，不是第二套账、处方、发药或财务报表。",
  missingPrice: "未找到有效 ERP 价目，不能创建收费单。系统不会编造单价。",
  inactivePrice: "该项目价目已停用，不能收费。",
  currencyMismatch: "收费币种与价目币种不一致，不能收费。",
  inexactLineAmount: "数量与单价无法精确表示为最小货币单位，不能自动舍入。",
  zeroQuantity: "数量必须大于零。",
  callerSuppliedPrice: "不允许调用方自报单价。",
  draftCannotPay: "草稿收费单不能收款，必须先过账。",
  voidedCannotPay: "已作废收费单不能收款。",
  alreadyPosted: "收费单已过账。",
  notDraft: "只有草稿收费单可以过账。",
  overpay: "付款金额超过欠款，不能超收。",
  zeroPayment: "付款金额必须大于零。",
  externalReferenceRequired: "外部已确认付款必须提供渠道与回执标识。",
  unsupportedPaymentMethod: "P0 只登记现金或外部渠道已确认的支付结果。",
  voidReasonRequired: "作废必须填写原因，原单会保留，不会删除。",
  alreadyVoided: "收费单已作废，不能再次作废、过账、收款或退款。",
  voidRequiresFullRefund:
    "仍有净收款的过账单不能直接作废，必须先退款至净收为零。",
  draftCannotRefund: "草稿收费单不能退款。",
  voidedCannotRefund: "已作废收费单不能退款。",
  refundExceedsPaid: "退款金额超过净已收，不能超退。",
  zeroRefund: "退款金额必须大于零。",
  varianceNotAdjusted: "日结差异只显示，系统不会自动改账。",
  aiCannotBill:
    "AI 不能创建收费单、过账、登记付款、作废、退款、读取日结或导入期初应收。",
  openingReceivableLabel: "期初应收",
  openingReceivableNotItemPrice:
    "期初应收是历史欠款导入，不是普通就诊收费，不能当作 ERP Item Price 旁路。",
  openingReceivableZero: "期初应收金额必须大于零。",
  expenseAction: "登记日常支出",
  voidExpenseAction: "作废支出记录",
  expenseLabel: "日常支出",
  netCashDrawerLabel: "钱箱现金净变动",
  zeroExpense: "支出金额必须大于零。",
  expensePayeeRequired: "支出收款人/经手人必须填写。",
  expenseDescriptionRequired: "支出用途说明必须填写。",
  expenseAlreadyVoided: "支出记录已作废，不能再次作废。",
  voidExpenseReasonRequired: "作废支出必须填写原因，原单会保留，不会删除。",
  aiCannotExpense: "AI 不能登记支出、作废支出或读取支出明细。",
} as const;

export class BillingRuleError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 409) {
    super(message);
    this.name = "BillingRuleError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export const billableServiceItemSchema = z.object({
  id: entityIdSchema,
  code: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(120),
  active: z.boolean(),
  currency: currencySchema,
  defaultUnitAmountMinor: minorAmountSchema,
  providerReference: z.string().trim().min(1).max(128),
  priceListVersion: z.string().trim().min(1).max(64).optional(),
  erpItemCode: z.string().trim().min(1).max(128).optional(),
});

export const erpItemPriceSnapshotSchema = z.object({
  serviceItemId: entityIdSchema,
  erpItemCode: z.string().trim().min(1).max(128),
  code: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(120),
  active: z.boolean(),
  currency: currencySchema,
  unitAmountMinor: minorAmountSchema,
  priceListName: z.string().trim().min(1).max(120),
  priceListVersion: z.string().trim().min(1).max(64),
  validFrom: z.string().date(),
  validUntil: z.string().date().optional(),
});

export const billingChargeLineSchema = z.object({
  lineId: entityIdSchema,
  serviceItemId: entityIdSchema,
  serviceCodeSnapshot: z.string().trim().min(1).max(64),
  serviceNameSnapshot: z.string().trim().min(1).max(120),
  erpItemCode: z.string().trim().min(1).max(128),
  priceListVersion: z.string().trim().min(1).max(64),
  priceSource: z.enum(["ERPNEXT_ITEM_PRICE", "OPENING_RECEIVABLE_IMPORT"]),
  quantityDecimal: quantityDecimalSchema,
  unitAmountMinor: minorAmountSchema,
  lineAmountMinor: minorAmountSchema,
});

export const billingPaymentSchema = z.object({
  paymentId: entityIdSchema,
  method: billingPaymentMethodSchema,
  amountMinor: z.number().int().safe().min(1),
  receivedAt: z.string().datetime(),
  externalChannel: z.string().trim().min(1).max(64).optional(),
  externalReference: z.string().trim().min(1).max(128).optional(),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
});

export const billingRefundSchema = z.object({
  refundId: entityIdSchema,
  method: billingPaymentMethodSchema,
  amountMinor: z.number().int().safe().min(1),
  reason: z.string().trim().min(1).max(500),
  reasonCode: z.enum(["REFUND", "REVERSAL"]),
  refundedAt: z.string().datetime(),
  externalChannel: z.string().trim().min(1).max(64).optional(),
  externalReference: z.string().trim().min(1).max(128).optional(),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
});

export const billingChargeSchema = z.object({
  id: entityIdSchema,
  tenantId: entityIdSchema,
  clinicId: entityIdSchema,
  encounterId: entityIdSchema.optional(),
  patientId: entityIdSchema.optional(),
  creditNote: z.string().trim().min(1).max(500).optional(),
  origin: z
    .enum(["VISIT_CHARGE", "OPENING_RECEIVABLE"])
    .default("VISIT_CHARGE"),
  sourceSystem: z.string().trim().min(1).max(64).optional(),
  sourceRecordId: z.string().trim().min(1).max(128).optional(),
  status: billingChargeStatusSchema,
  settlementStatus: billingSettlementStatusSchema,
  currency: currencySchema,
  chargeTotalMinor: minorAmountSchema,
  postedChargeTotalMinor: minorAmountSchema,
  paidTotalMinor: minorAmountSchema,
  refundedTotalMinor: minorAmountSchema,
  outstandingMinor: minorAmountSchema,
  businessDate: z.string().date(),
  priceSourceContractVersion: z.enum([
    billingPriceSourceContractVersion,
    openingReceivableContractVersion,
  ]),
  dailyCloseContractVersion: z.enum([
    billingDailyCloseContractVersionV1,
    billingDailyCloseContractVersionV2,
  ]),
  providerReference: z.string().trim().min(1).max(128),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
  voidReason: z.string().trim().min(1).max(500).optional(),
  voidReasonCode: z.enum(["VOID", "REVERSAL"]).optional(),
  voidedAt: z.string().datetime().optional(),
  lines: z.array(billingChargeLineSchema).min(1),
  payments: z.array(billingPaymentSchema),
  refunds: z.array(billingRefundSchema),
});

export const dailySummarySchema = z.object({
  businessDate: z.string().date(),
  clinicTimezone: z.string().trim().min(1).max(64),
  currency: currencySchema,
  dailyCloseContractVersion: z.enum([
    billingDailyCloseContractVersionV1,
    billingDailyCloseContractVersionV2,
  ]),
  postedChargeTotalMinor: minorAmountSchema,
  postedChargeCount: z.number().int().min(0),
  voidedChargeCount: z.number().int().min(0),
  voidedChargeTotalMinor: minorAmountSchema,
  receivedTotalMinor: minorAmountSchema,
  outstandingTotalMinor: minorAmountSchema,
  refundTotalMinor: minorAmountSchema,
  expenseTotalMinor: minorAmountSchema.default(0),
  netCashDrawerMinor: z.number().int().safe().default(0),
  // 维度二（收付实现制 / 资金自然日口径，由 ERP writer 按 posting_date 聚合）
  cashReceivedMinor: minorAmountSchema.default(0),
  cashRefundMinor: minorAmountSchema.default(0),
  cashExpenseMinor: minorAmountSchema.default(0),
  varianceMinor: z.number().int().safe(),
  varianceAdjusted: z.literal(false),
  byPaymentMethod: z.array(
    z.object({
      method: billingPaymentMethodSchema,
      receivedMinor: minorAmountSchema,
      refundMinor: minorAmountSchema,
      expenseMinor: minorAmountSchema.default(0),
      netMinor: z.number().int().safe(),
    }),
  ),
  byServiceItem: z.array(
    z.object({
      serviceItemId: entityIdSchema,
      serviceName: z.string().trim().min(1).max(120),
      postedChargeTotalMinor: minorAmountSchema,
      postedChargeCount: z.number().int().min(0),
    }),
  ),
  byExpenseCategory: z
    .array(
      z.object({
        category: z.string().trim().min(1).max(64),
        totalMinor: minorAmountSchema,
        count: z.number().int().min(0),
      }),
    )
    .default([]),
});

export function summarizeEncounterBilling(
  encounterId: string,
  charges: readonly BillingCharge[],
): EncounterBillingStatus {
  const encounterCharges = charges.filter(
    (charge) =>
      charge.origin === "VISIT_CHARGE" && charge.encounterId === encounterId,
  );
  if (encounterCharges.length === 0) {
    return { encounterId, status: "NOT_STARTED", chargeCount: 0 };
  }

  const active = encounterCharges.filter(
    (charge) => charge.status !== "VOIDED",
  );
  if (active.length === 0) {
    return {
      encounterId,
      status: "VOIDED",
      chargeCount: encounterCharges.length,
    };
  }
  if (active.some((charge) => charge.status === "DRAFT")) {
    return {
      encounterId,
      status: "DRAFT",
      chargeCount: encounterCharges.length,
    };
  }
  if (active.some((charge) => charge.outstandingMinor > 0)) {
    return {
      encounterId,
      status: "PAYMENT_DUE",
      chargeCount: encounterCharges.length,
    };
  }
  return {
    encounterId,
    status: "PAID",
    chargeCount: encounterCharges.length,
  };
}

export const serviceItemSearchSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  active: z.coerce.boolean().optional(),
});

export const billingChargeCreateSchema = z.strictObject({
  encounterId: entityIdSchema.optional(),
  patientId: entityIdSchema.optional(),
  creditNote: z.string().trim().min(1).max(500).optional(),
  businessDate: z.string().date(),
  currency: currencySchema,
  lines: z
    .array(
      z.strictObject({
        serviceItemId: entityIdSchema,
        quantityDecimal: quantityDecimalSchema,
      }),
    )
    .min(1),
});

export const billingExpenseCategories = [
  "OFFICE_SUPPLIES",
  "UTILITIES",
  "COURIER",
  "MEDICAL_SUPPLIES",
  "MISCELLANEOUS",
] as const;
export const billingExpenseCategorySchema = z.enum(billingExpenseCategories);

export const billingExpenseStatuses = ["RECORDED", "VOIDED"] as const;
export const billingExpenseStatusSchema = z.enum(billingExpenseStatuses);

export const billingExpenseSchema = z.object({
  id: entityIdSchema,
  tenantId: entityIdSchema,
  clinicId: entityIdSchema,
  businessDate: z.string().date(),
  category: billingExpenseCategorySchema,
  amountMinor: z.number().int().safe().min(1),
  currency: currencySchema,
  paymentMethod: billingPaymentMethodSchema,
  payee: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  status: billingExpenseStatusSchema,
  recordedAt: z.string().datetime(),
  actorId: z.string().trim().min(1).max(64),
  actorRole: z.string().trim().min(1).max(64),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
  externalChannel: z.string().trim().min(1).max(64).optional(),
  externalReference: z.string().trim().min(1).max(128).optional(),
  voidReason: z.string().trim().min(1).max(500).optional(),
  voidedAt: z.string().datetime().optional(),
});

export const billingExpenseCreateSchema = z
  .object({
    businessDate: z.string().date(),
    category: billingExpenseCategorySchema,
    amountMinor: z.number().int().safe().min(1),
    currency: currencySchema.default("CNY"),
    paymentMethod: billingPaymentMethodSchema.default("CASH"),
    payee: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(500),
    externalChannel: z.string().trim().min(1).max(64).optional(),
    externalReference: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((value, context) => {
    if (value.paymentMethod === "EXTERNAL_CONFIRMED") {
      if (!value.externalChannel || !value.externalReference) {
        context.addIssue({
          code: "custom",
          message: billingCopy.externalReferenceRequired,
        });
      }
    }
  });

export const billingExpenseVoidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const billingExpenseQuerySchema = z.object({
  date: z.string().date().optional(),
});

export const billingOpeningReceivableImportSchema = z.strictObject({
  sourceSystem: z.string().trim().min(1).max(64),
  sourceId: z.string().trim().min(1).max(128),
  amountMinor: z.number().int().safe().min(1),
  currency: currencySchema,
  businessDate: z.string().date(),
  patientId: entityIdSchema.optional(),
});

export const billingChargeVoidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  reasonCode: z.enum(["VOID", "REVERSAL"]).default("VOID"),
});

export const billingPaymentCreateSchema = z
  .object({
    method: billingPaymentMethodSchema,
    amountMinor: z.number().int().safe().min(1),
    externalChannel: z.string().trim().min(1).max(64).optional(),
    externalReference: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((value, context) => {
    if (value.method === "EXTERNAL_CONFIRMED") {
      if (!value.externalChannel || !value.externalReference) {
        context.addIssue({
          code: "custom",
          message: billingCopy.externalReferenceRequired,
        });
      }
    }
  });

export const billingRefundCreateSchema = z
  .object({
    method: billingPaymentMethodSchema,
    amountMinor: z.number().int().safe().min(1),
    reason: z.string().trim().min(1).max(500),
    reasonCode: z.enum(["REFUND", "REVERSAL"]).default("REFUND"),
    externalChannel: z.string().trim().min(1).max(64).optional(),
    externalReference: z.string().trim().min(1).max(128).optional(),
  })
  .superRefine((value, context) => {
    if (value.method === "EXTERNAL_CONFIRMED") {
      if (!value.externalChannel || !value.externalReference) {
        context.addIssue({
          code: "custom",
          message: billingCopy.externalReferenceRequired,
        });
      }
    }
  });

export const dailySummaryQuerySchema = z.object({
  date: z.string().date(),
});

export type BillableServiceItem = z.infer<typeof billableServiceItemSchema>;
export type ErpItemPriceSnapshot = z.infer<typeof erpItemPriceSnapshotSchema>;
export type BillingCharge = z.infer<typeof billingChargeSchema>;
export type BillingChargeLine = z.infer<typeof billingChargeLineSchema>;
export type BillingChargeStatus = z.infer<typeof billingChargeStatusSchema>;
export type BillingSettlementStatus = z.infer<
  typeof billingSettlementStatusSchema
>;
export type BillingPayment = z.infer<typeof billingPaymentSchema>;
export type BillingRefund = z.infer<typeof billingRefundSchema>;
export type BillingPaymentMethod = z.infer<typeof billingPaymentMethodSchema>;
export type DailySummary = z.infer<typeof dailySummarySchema>;
export type ServiceItemSearch = z.infer<typeof serviceItemSearchSchema>;
export type BillingChargeCreateInput = z.infer<
  typeof billingChargeCreateSchema
>;
export type BillingOpeningReceivableImportInput = z.infer<
  typeof billingOpeningReceivableImportSchema
>;
export type BillingChargeVoidInput = z.infer<typeof billingChargeVoidSchema>;
export type BillingPaymentCreateInput = z.infer<
  typeof billingPaymentCreateSchema
>;
export type BillingRefundCreateInput = z.infer<
  typeof billingRefundCreateSchema
>;
export type DailySummaryQuery = z.infer<typeof dailySummaryQuerySchema>;
export type BillingExpenseCategory = z.infer<
  typeof billingExpenseCategorySchema
>;
export type BillingExpenseStatus = z.infer<typeof billingExpenseStatusSchema>;
export type BillingExpense = z.infer<typeof billingExpenseSchema>;
export type BillingExpenseCreateInput = z.infer<
  typeof billingExpenseCreateSchema
>;
export type BillingExpenseVoidInput = z.infer<typeof billingExpenseVoidSchema>;
export type BillingExpenseQuery = z.infer<typeof billingExpenseQuerySchema>;

export function toBillableServiceItem(
  price: ErpItemPriceSnapshot,
): BillableServiceItem {
  return {
    id: price.serviceItemId,
    code: price.code,
    displayName: price.displayName,
    active: price.active,
    currency: price.currency,
    defaultUnitAmountMinor: price.unitAmountMinor,
    providerReference: `erpnext:item-price:${price.erpItemCode}:${price.priceListVersion}`,
    priceListVersion: price.priceListVersion,
    erpItemCode: price.erpItemCode,
  };
}

function isPriceValidOn(
  price: ErpItemPriceSnapshot,
  businessDate: string,
): boolean {
  if (price.validFrom > businessDate) return false;
  if (price.validUntil && price.validUntil < businessDate) return false;
  return true;
}

export function allocateLineAmountMinor(
  quantityDecimal: string,
  unitAmountMinor: number,
): number {
  if (compareDecimalStrings(quantityDecimal, "0") <= 0) {
    throw new BillingRuleError(
      "BILLING_ZERO_QUANTITY",
      billingCopy.zeroQuantity,
    );
  }
  const product = multiplyDecimalStrings(
    quantityDecimal,
    String(unitAmountMinor),
  );
  if (!/^(?:0|[1-9]\d*)$/.test(product)) {
    throw new BillingRuleError(
      "BILLING_LINE_AMOUNT_NOT_EXACT",
      billingCopy.inexactLineAmount,
    );
  }
  const minor = Number(product);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new BillingRuleError(
      "BILLING_LINE_AMOUNT_NOT_EXACT",
      billingCopy.inexactLineAmount,
    );
  }
  return minor;
}

function requirePrice(
  prices: readonly ErpItemPriceSnapshot[],
  serviceItemId: string,
  currency: string,
  businessDate: string,
): ErpItemPriceSnapshot {
  const matches = prices.filter((item) => item.serviceItemId === serviceItemId);
  if (matches.length === 0) {
    throw new BillingRuleError(
      "PRICE_SOURCE_NOT_ESTABLISHED",
      billingCopy.missingPrice,
    );
  }
  const valid = matches.filter(
    (item) =>
      item.active &&
      item.currency === currency &&
      isPriceValidOn(item, businessDate),
  );
  if (valid.length !== 1) {
    if (matches.some((item) => !item.active)) {
      throw new BillingRuleError(
        "PRICE_SOURCE_NOT_ESTABLISHED",
        billingCopy.inactivePrice,
      );
    }
    if (matches.some((item) => item.currency !== currency)) {
      throw new BillingRuleError(
        "PRICE_SOURCE_NOT_ESTABLISHED",
        billingCopy.currencyMismatch,
      );
    }
    throw new BillingRuleError(
      "PRICE_SOURCE_NOT_ESTABLISHED",
      billingCopy.missingPrice,
    );
  }
  const price = valid[0];
  if (!price) {
    throw new BillingRuleError(
      "PRICE_SOURCE_NOT_ESTABLISHED",
      billingCopy.missingPrice,
    );
  }
  return price;
}

function settlementOf(
  status: BillingChargeStatus,
  chargeTotalMinor: number,
  paidTotalMinor: number,
): {
  settlementStatus: BillingSettlementStatus;
  outstandingMinor: number;
  postedChargeTotalMinor: number;
} {
  if (status === "VOIDED") {
    return {
      settlementStatus: "VOIDED",
      outstandingMinor: 0,
      postedChargeTotalMinor: 0,
    };
  }
  if (status !== "POSTED") {
    return {
      settlementStatus: "DRAFT_UNPOSTED",
      outstandingMinor: chargeTotalMinor,
      postedChargeTotalMinor: 0,
    };
  }
  const outstandingMinor = chargeTotalMinor - paidTotalMinor;
  const settlementStatus: BillingSettlementStatus =
    paidTotalMinor === 0
      ? "UNPAID"
      : outstandingMinor === 0
        ? "PAID"
        : "PARTIALLY_PAID";
  return {
    settlementStatus,
    outstandingMinor,
    postedChargeTotalMinor: chargeTotalMinor,
  };
}

export function assembleDraftCharge(input: {
  chargeId: string;
  tenantId: string;
  clinicId: string;
  encounterId?: string;
  businessDate: string;
  currency: string;
  createInput: BillingChargeCreateInput;
  prices: readonly ErpItemPriceSnapshot[];
  sourceOperationId: string;
  correlationId: string;
  providerReference: string;
}): BillingCharge {
  if ("unitAmountMinor" in (input.createInput as object)) {
    throw new BillingRuleError(
      "CALLER_SUPPLIED_PRICE_FORBIDDEN",
      billingCopy.callerSuppliedPrice,
      400,
    );
  }
  const lines: BillingChargeLine[] = input.createInput.lines.map(
    (line, index) => {
      const price = requirePrice(
        input.prices,
        line.serviceItemId,
        input.currency,
        input.businessDate,
      );
      const lineAmountMinor = allocateLineAmountMinor(
        line.quantityDecimal,
        price.unitAmountMinor,
      );
      return {
        lineId: `line-${index + 1}`,
        serviceItemId: line.serviceItemId,
        serviceCodeSnapshot: price.code,
        serviceNameSnapshot: price.displayName,
        erpItemCode: price.erpItemCode,
        priceListVersion: price.priceListVersion,
        priceSource: "ERPNEXT_ITEM_PRICE",
        quantityDecimal: line.quantityDecimal,
        unitAmountMinor: price.unitAmountMinor,
        lineAmountMinor,
      };
    },
  );
  const chargeTotalMinor = lines.reduce(
    (sum, line) => sum + line.lineAmountMinor,
    0,
  );
  const settlement = settlementOf("DRAFT", chargeTotalMinor, 0);
  return billingChargeSchema.parse({
    id: input.chargeId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    ...(input.encounterId ? { encounterId: input.encounterId } : {}),
    ...(input.createInput.patientId
      ? { patientId: input.createInput.patientId }
      : {}),
    ...(input.createInput.creditNote
      ? { creditNote: input.createInput.creditNote }
      : {}),
    origin: "VISIT_CHARGE",
    status: "DRAFT",
    currency: input.currency,
    chargeTotalMinor,
    paidTotalMinor: 0,
    refundedTotalMinor: 0,
    businessDate: input.businessDate,
    priceSourceContractVersion: billingPriceSourceContractVersion,
    dailyCloseContractVersion: billingDailyCloseContractVersion,
    providerReference: input.providerReference,
    sourceOperationId: input.sourceOperationId,
    correlationId: input.correlationId,
    lines,
    payments: [],
    refunds: [],
    ...settlement,
  });
}

export function assembleOpeningReceivableCharge(input: {
  chargeId: string;
  tenantId: string;
  clinicId: string;
  importInput: BillingOpeningReceivableImportInput;
  sourceOperationId: string;
  correlationId: string;
}): BillingCharge {
  if (input.importInput.amountMinor <= 0) {
    throw new BillingRuleError(
      "OPENING_RECEIVABLE_ZERO",
      billingCopy.openingReceivableZero,
      400,
    );
  }
  const settlement = settlementOf("POSTED", input.importInput.amountMinor, 0);
  return billingChargeSchema.parse({
    id: input.chargeId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    ...(input.importInput.patientId
      ? { patientId: input.importInput.patientId }
      : {}),
    origin: "OPENING_RECEIVABLE",
    sourceSystem: input.importInput.sourceSystem,
    sourceRecordId: input.importInput.sourceId,
    status: "POSTED",
    currency: input.importInput.currency,
    chargeTotalMinor: input.importInput.amountMinor,
    paidTotalMinor: 0,
    refundedTotalMinor: 0,
    businessDate: input.importInput.businessDate,
    priceSourceContractVersion: openingReceivableContractVersion,
    dailyCloseContractVersion: billingDailyCloseContractVersion,
    providerReference: `opening-receivable:${input.importInput.sourceSystem}:${input.importInput.sourceId}`,
    sourceOperationId: input.sourceOperationId,
    correlationId: input.correlationId,
    lines: [
      {
        lineId: "line-opening-1",
        serviceItemId: openingReceivableServiceItemId,
        serviceCodeSnapshot: "OPENING_AR",
        serviceNameSnapshot: billingCopy.openingReceivableLabel,
        erpItemCode: "OPENING_RECEIVABLE",
        priceListVersion: openingReceivableContractVersion,
        priceSource: "OPENING_RECEIVABLE_IMPORT",
        quantityDecimal: "1",
        unitAmountMinor: input.importInput.amountMinor,
        lineAmountMinor: input.importInput.amountMinor,
      },
    ],
    payments: [],
    refunds: [],
    ...settlement,
  });
}

export function postDraftCharge(charge: BillingCharge): BillingCharge {
  if (charge.status === "VOIDED") {
    throw new BillingRuleError(
      "BILLING_ALREADY_VOIDED",
      billingCopy.alreadyVoided,
    );
  }
  if (charge.status === "POSTED") {
    throw new BillingRuleError(
      "BILLING_ALREADY_POSTED",
      billingCopy.alreadyPosted,
    );
  }
  if (charge.status !== "DRAFT") {
    throw new BillingRuleError("BILLING_NOT_DRAFT", billingCopy.notDraft);
  }
  const settlement = settlementOf("POSTED", charge.chargeTotalMinor, 0);
  return billingChargeSchema.parse({
    ...charge,
    status: "POSTED",
    ...settlement,
  });
}

export function applyPayment(
  charge: BillingCharge,
  payment: Omit<BillingPayment, "paymentId"> & { paymentId: string },
): BillingCharge {
  if (charge.status === "DRAFT") {
    throw new BillingRuleError(
      "BILLING_DRAFT_CANNOT_PAY",
      billingCopy.draftCannotPay,
    );
  }
  if (charge.status !== "POSTED") {
    throw new BillingRuleError(
      "BILLING_VOIDED_CANNOT_PAY",
      billingCopy.voidedCannotPay,
    );
  }
  if (payment.amountMinor <= 0) {
    throw new BillingRuleError(
      "BILLING_ZERO_PAYMENT",
      billingCopy.zeroPayment,
      400,
    );
  }
  if (payment.amountMinor > charge.outstandingMinor) {
    throw new BillingRuleError(
      "BILLING_OVERPAY_FORBIDDEN",
      billingCopy.overpay,
    );
  }
  if (
    payment.method === "EXTERNAL_CONFIRMED" &&
    (!payment.externalChannel || !payment.externalReference)
  ) {
    throw new BillingRuleError(
      "BILLING_EXTERNAL_REFERENCE_REQUIRED",
      billingCopy.externalReferenceRequired,
      400,
    );
  }
  const paidTotalMinor = charge.paidTotalMinor + payment.amountMinor;
  const settlement = settlementOf(
    "POSTED",
    charge.chargeTotalMinor,
    paidTotalMinor,
  );
  return billingChargeSchema.parse({
    ...charge,
    paidTotalMinor,
    payments: [...charge.payments, billingPaymentSchema.parse(payment)],
    ...settlement,
  });
}

export function applyRefund(
  charge: BillingCharge,
  refund: Omit<BillingRefund, "refundId"> & { refundId: string },
): BillingCharge {
  if (charge.status === "DRAFT") {
    throw new BillingRuleError(
      "BILLING_DRAFT_CANNOT_REFUND",
      billingCopy.draftCannotRefund,
    );
  }
  if (charge.status !== "POSTED") {
    throw new BillingRuleError(
      "BILLING_VOIDED_CANNOT_REFUND",
      billingCopy.voidedCannotRefund,
    );
  }
  if (refund.amountMinor <= 0) {
    throw new BillingRuleError(
      "BILLING_ZERO_REFUND",
      billingCopy.zeroRefund,
      400,
    );
  }
  if (refund.amountMinor > charge.paidTotalMinor) {
    throw new BillingRuleError(
      "BILLING_REFUND_EXCEEDS_PAID",
      billingCopy.refundExceedsPaid,
    );
  }
  if (
    refund.method === "EXTERNAL_CONFIRMED" &&
    (!refund.externalChannel || !refund.externalReference)
  ) {
    throw new BillingRuleError(
      "BILLING_EXTERNAL_REFERENCE_REQUIRED",
      billingCopy.externalReferenceRequired,
      400,
    );
  }
  const paidTotalMinor = charge.paidTotalMinor - refund.amountMinor;
  const refundedTotalMinor = charge.refundedTotalMinor + refund.amountMinor;
  const settlement = settlementOf(
    "POSTED",
    charge.chargeTotalMinor,
    paidTotalMinor,
  );
  return billingChargeSchema.parse({
    ...charge,
    paidTotalMinor,
    refundedTotalMinor,
    refunds: [...charge.refunds, billingRefundSchema.parse(refund)],
    ...settlement,
  });
}

export function voidChargeRecord(
  charge: BillingCharge,
  input: BillingChargeVoidInput,
  voidedAt: string,
): BillingCharge {
  if (charge.status === "VOIDED") {
    throw new BillingRuleError(
      "BILLING_ALREADY_VOIDED",
      billingCopy.alreadyVoided,
    );
  }
  if (charge.status === "POSTED" && charge.paidTotalMinor > 0) {
    throw new BillingRuleError(
      "BILLING_VOID_REQUIRES_FULL_REFUND",
      billingCopy.voidRequiresFullRefund,
    );
  }
  if (charge.status !== "DRAFT" && charge.status !== "POSTED") {
    throw new BillingRuleError(
      "BILLING_ALREADY_VOIDED",
      billingCopy.alreadyVoided,
    );
  }
  const settlement = settlementOf("VOIDED", charge.chargeTotalMinor, 0);
  return billingChargeSchema.parse({
    ...charge,
    status: "VOIDED",
    voidReason: input.reason,
    voidReasonCode: input.reasonCode,
    voidedAt,
    paidTotalMinor: 0,
    ...settlement,
  });
}

export function assembleExpense(input: {
  expenseId: string;
  tenantId: string;
  clinicId: string;
  createInput: BillingExpenseCreateInput;
  actorId: string;
  actorRole: string;
  sourceOperationId: string;
  correlationId: string;
  recordedAt?: string;
}): BillingExpense {
  if (input.createInput.amountMinor <= 0) {
    throw new BillingRuleError(
      "BILLING_ZERO_EXPENSE",
      billingCopy.zeroExpense,
      400,
    );
  }
  return billingExpenseSchema.parse({
    id: input.expenseId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    businessDate: input.createInput.businessDate,
    category: input.createInput.category,
    amountMinor: input.createInput.amountMinor,
    currency: input.createInput.currency,
    paymentMethod: input.createInput.paymentMethod,
    payee: input.createInput.payee,
    description: input.createInput.description,
    status: "RECORDED",
    recordedAt: input.recordedAt ?? new Date().toISOString(),
    actorId: input.actorId,
    actorRole: input.actorRole,
    sourceOperationId: input.sourceOperationId,
    correlationId: input.correlationId,
    ...(input.createInput.externalChannel
      ? { externalChannel: input.createInput.externalChannel }
      : {}),
    ...(input.createInput.externalReference
      ? { externalReference: input.createInput.externalReference }
      : {}),
  });
}

export function voidExpenseRecord(
  expense: BillingExpense,
  input: BillingExpenseVoidInput,
  voidedAt: string,
): BillingExpense {
  if (expense.status === "VOIDED") {
    throw new BillingRuleError(
      "EXPENSE_ALREADY_VOIDED",
      billingCopy.expenseAlreadyVoided,
    );
  }
  if (!input.reason.trim()) {
    throw new BillingRuleError(
      "VOID_EXPENSE_REASON_REQUIRED",
      billingCopy.voidExpenseReasonRequired,
      400,
    );
  }
  return billingExpenseSchema.parse({
    ...expense,
    status: "VOIDED",
    voidReason: input.reason,
    voidedAt,
  });
}

export function toClinicDate(
  isoTimestamp: string,
  timezone: string = billingClinicTimezone,
): string {
  try {
    const d = new Date(isoTimestamp);
    if (Number.isNaN(d.getTime())) return isoTimestamp.slice(0, 10);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return isoTimestamp.slice(0, 10);
  }
}

export function aggregateDailySummary(input: {
  businessDate: string;
  clinicTimezone: string;
  currency: string;
  charges: readonly BillingCharge[];
  expenses?: readonly BillingExpense[];
}): DailySummary {
  // 维度一：收费单业务发生维度（Accrual Charge Horizon，应收债权与开单结算视图）
  // 严格按 charge.businessDate === input.businessDate 进行单据全生命周期统计
  const scoped = input.charges.filter(
    (charge) => charge.businessDate === input.businessDate,
  );
  const posted = scoped.filter((charge) => charge.status === "POSTED");
  const voided = scoped.filter((charge) => charge.status === "VOIDED");
  const postedChargeTotalMinor = sumMinor(
    posted.map((charge) => charge.chargeTotalMinor),
  );
  const receivedTotalMinor = sumMinor(
    posted.map((charge) => charge.paidTotalMinor),
  );
  const outstandingTotalMinor = sumMinor(
    posted.map((charge) => charge.outstandingMinor),
  );
  const refundTotalMinor = sumMinor(
    scoped.map((charge) => charge.refundedTotalMinor),
  );
  const varianceMinor =
    postedChargeTotalMinor - receivedTotalMinor - outstandingTotalMinor;

  const byServiceItem = posted.reduce<
    Array<{
      serviceItemId: string;
      serviceName: string;
      postedChargeTotalMinor: number;
      postedChargeCount: number;
    }>
  >((rows, charge) => {
    for (const line of charge.lines) {
      const existing = rows.find(
        (row) => row.serviceItemId === line.serviceItemId,
      );
      if (existing) {
        existing.postedChargeTotalMinor += line.lineAmountMinor;
        existing.postedChargeCount += 1;
      } else {
        rows.push({
          serviceItemId: line.serviceItemId,
          serviceName: line.serviceNameSnapshot,
          postedChargeTotalMinor: line.lineAmountMinor,
          postedChargeCount: 1,
        });
      }
    }
    return rows;
  }, []);

  // 维度二：钱箱资金流水维度（Cash Flow Event Horizon，打烊现金盘点与钱箱交接视图）
  // 统计在 input.businessDate 自然日（在 input.clinicTimezone 时区下）实际发生的所有收、退、支流动
  const paymentsOnDate = input.charges.flatMap((charge) =>
    charge.payments.filter(
      (payment) =>
        toClinicDate(payment.receivedAt, input.clinicTimezone) ===
        input.businessDate,
    ),
  );

  const refundsOnDate = input.charges.flatMap((charge) =>
    charge.refunds.filter(
      (refund) =>
        toClinicDate(refund.refundedAt, input.clinicTimezone) ===
        input.businessDate,
    ),
  );

  const expensesOnDate = (input.expenses ?? []).filter(
    (expense) =>
      expense.status === "RECORDED" &&
      toClinicDate(expense.recordedAt, input.clinicTimezone) ===
        input.businessDate,
  );

  const expenseTotalMinor = sumMinor(
    expensesOnDate.map((expense) => expense.amountMinor),
  );

  const byPaymentMethod = billingPaymentMethods.map((method) => {
    const receivedMinor = sumMinor(
      paymentsOnDate
        .filter((payment) => payment.method === method)
        .map((payment) => payment.amountMinor),
    );
    const refundMinor = sumMinor(
      refundsOnDate
        .filter((refund) => refund.method === method)
        .map((refund) => refund.amountMinor),
    );
    const expenseMinor = sumMinor(
      expensesOnDate
        .filter((expense) => expense.paymentMethod === method)
        .map((expense) => expense.amountMinor),
    );
    return {
      method,
      receivedMinor,
      refundMinor,
      expenseMinor,
      netMinor: receivedMinor - refundMinor - expenseMinor,
    };
  });

  const cashMethodRow = byPaymentMethod.find((row) => row.method === "CASH");
  const netCashDrawerMinor = cashMethodRow
    ? cashMethodRow.receivedMinor -
      cashMethodRow.refundMinor -
      cashMethodRow.expenseMinor
    : 0;

  const byExpenseCategory = billingExpenseCategories.map((category) => {
    const matching = expensesOnDate.filter((e) => e.category === category);
    return {
      category,
      totalMinor: sumMinor(matching.map((e) => e.amountMinor)),
      count: matching.length,
    };
  });

  return dailySummarySchema.parse({
    businessDate: input.businessDate,
    clinicTimezone: input.clinicTimezone,
    currency: input.currency,
    dailyCloseContractVersion: billingDailyCloseContractVersion,
    postedChargeTotalMinor,
    postedChargeCount: posted.length,
    voidedChargeCount: voided.length,
    voidedChargeTotalMinor: sumMinor(
      voided.map((charge) => charge.chargeTotalMinor),
    ),
    receivedTotalMinor,
    outstandingTotalMinor,
    refundTotalMinor,
    expenseTotalMinor,
    netCashDrawerMinor,
    varianceMinor,
    varianceAdjusted: false,
    byPaymentMethod,
    byServiceItem,
    byExpenseCategory,
  });
}

export function sumMinor(amounts: readonly number[]): number {
  return amounts.reduce((sum, amount) => {
    const next = addDecimalStrings(String(sum), String(amount));
    return Number(next);
  }, 0);
}
