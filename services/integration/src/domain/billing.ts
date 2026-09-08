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

export const billingChargeStatuses = ["DRAFT", "POSTED", "VOIDED"] as const;
export const billingChargeStatusSchema = z.enum(billingChargeStatuses);

export const billingSettlementStatuses = [
  "DRAFT_UNPOSTED",
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
] as const;
export const billingSettlementStatusSchema = z.enum(billingSettlementStatuses);

export const billingPaymentMethods = ["CASH", "EXTERNAL_CONFIRMED"] as const;
export const billingPaymentMethodSchema = z.enum(billingPaymentMethods);

export const billingCopy = {
  createAction: "创建收费单",
  postAction: "过账收费单",
  payAction: "登记付款",
  outstandingLabel: "欠款",
  paidLabel: "已收",
  totalLabel: "应收",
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
  voidNotInScope: "作废、退款、冲正与日结不属于本切片，不能执行。",
  aiCannotBill: "AI 不能创建收费单、过账或登记付款。",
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
  priceSource: z.literal("ERPNEXT_ITEM_PRICE"),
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

export const billingChargeSchema = z.object({
  id: entityIdSchema,
  tenantId: entityIdSchema,
  clinicId: entityIdSchema,
  encounterId: entityIdSchema.optional(),
  status: billingChargeStatusSchema,
  settlementStatus: billingSettlementStatusSchema,
  currency: currencySchema,
  chargeTotalMinor: minorAmountSchema,
  postedChargeTotalMinor: minorAmountSchema,
  paidTotalMinor: minorAmountSchema,
  outstandingMinor: minorAmountSchema,
  businessDate: z.string().date(),
  priceSourceContractVersion: z.literal(billingPriceSourceContractVersion),
  providerReference: z.string().trim().min(1).max(128),
  sourceOperationId: z.string().trim().min(1).max(128),
  correlationId: z.string().trim().min(1).max(128),
  lines: z.array(billingChargeLineSchema).min(1),
  payments: z.array(billingPaymentSchema),
});

export const dailySummarySchema = z.object({
  businessDate: z.string().date(),
  clinicTimezone: z.string().trim().min(1).max(64),
  currency: currencySchema,
  postedChargeTotalMinor: minorAmountSchema,
  postedChargeCount: z.number().int().min(0),
  voidedChargeCount: z.number().int().min(0),
  byServiceItem: z.array(
    z.object({
      serviceItemId: entityIdSchema,
      serviceName: z.string().trim().min(1).max(120),
      postedChargeTotalMinor: minorAmountSchema,
      postedChargeCount: z.number().int().min(0),
    }),
  ),
});

export const serviceItemSearchSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  active: z.coerce.boolean().optional(),
});

export const billingChargeCreateSchema = z.strictObject({
  encounterId: entityIdSchema.optional(),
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

export const billingChargeVoidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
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
export type BillingPaymentMethod = z.infer<typeof billingPaymentMethodSchema>;
export type DailySummary = z.infer<typeof dailySummarySchema>;
export type ServiceItemSearch = z.infer<typeof serviceItemSearchSchema>;
export type BillingChargeCreateInput = z.infer<
  typeof billingChargeCreateSchema
>;
export type BillingChargeVoidInput = z.infer<typeof billingChargeVoidSchema>;
export type BillingPaymentCreateInput = z.infer<
  typeof billingPaymentCreateSchema
>;
export type DailySummaryQuery = z.infer<typeof dailySummaryQuerySchema>;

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
    status: "DRAFT",
    currency: input.currency,
    chargeTotalMinor,
    paidTotalMinor: 0,
    businessDate: input.businessDate,
    priceSourceContractVersion: billingPriceSourceContractVersion,
    providerReference: input.providerReference,
    sourceOperationId: input.sourceOperationId,
    correlationId: input.correlationId,
    lines,
    payments: [],
    ...settlement,
  });
}

export function postDraftCharge(charge: BillingCharge): BillingCharge {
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

export function rejectVoidAndDailyClose(): never {
  throw new BillingRuleError(
    "BILLING_VOID_AND_CLOSE_NOT_IN_SCOPE",
    billingCopy.voidNotInScope,
    503,
  );
}

export function sumMinor(amounts: readonly number[]): number {
  return amounts.reduce((sum, amount) => {
    const next = addDecimalStrings(String(sum), String(amount));
    return Number(next);
  }, 0);
}
