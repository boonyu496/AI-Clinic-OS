import type { ResourceScope } from "../domain/authorization.js";

export const erpNextBillingMappingVersion =
  "aci0147-billing-posting-v1" as const;

export type ErpBillingDocumentKind =
  "SALES_INVOICE" | "PAYMENT_ENTRY" | "PAYMENT_REFUND" | "EXPENSE_VOUCHER";
export type ErpBillingOutcome = "POSTED" | "REJECTED" | "UNKNOWN";

export type ErpBillingRejectionCode =
  | "IDEMPOTENCY_CONFLICT"
  | "OVERPAY_FORBIDDEN"
  | "INVOICE_NOT_POSTED"
  | "OVER_REFUND_FORBIDDEN"
  | "VOID_REQUIRES_FULL_REFUND";

export interface ErpSalesInvoiceLine {
  erpItemCode: string;
  quantityDecimal: string;
  unitAmountMinor: number;
}

export interface ErpBillingIdentity {
  scope: ResourceScope;
  correlationId: string;
  sourceEventId: string;
  idempotencyKey: string;
}

export interface ErpSalesInvoiceInput extends ErpBillingIdentity {
  customerCode: string;
  currency: "CNY";
  businessDate: string;
  lines: readonly ErpSalesInvoiceLine[];
}

export interface ErpPaymentEntryInput extends ErpBillingIdentity {
  customerCode: string;
  currency: "CNY";
  businessDate: string;
  amountMinor: number;
  modeOfPayment: "Cash";
  invoiceSourceEventId: string;
  invoiceIdempotencyKey: string;
}

export type ErpRefundEntryInput = ErpPaymentEntryInput;

export interface ErpExpenseEntryInput extends ErpBillingIdentity {
  currency: "CNY";
  businessDate: string;
  amountMinor: number;
  modeOfPayment: "Cash";
  category: string;
  payee: string;
  description: string;
}

export interface ErpBillingQueryInput extends ErpBillingIdentity {
  documentKind: ErpBillingDocumentKind;
}

export interface ErpBillingReceipt {
  outcome: ErpBillingOutcome;
  kind: ErpBillingDocumentKind;
  erpDocumentId?: string;
  grandTotalMinor?: number;
  outstandingMinor?: number;
  paidMinor?: number;
  rejectionCode?: ErpBillingRejectionCode;
}

export const erpNextDailyCloseContractVersion =
  "aci0130-daily-close-v1" as const;

export type ErpDailyClosePaymentMethod = "CASH" | "EXTERNAL_CONFIRMED";

export interface ErpDailyCloseQueryInput {
  scope: ResourceScope;
  correlationId: string;
  businessDate: string;
  clinicTimezone: string;
  currency: "CNY";
}

export interface ErpDailyClosePaymentMethodRow {
  method: ErpDailyClosePaymentMethod;
  receivedMinor: number;
  refundMinor: number;
  netMinor: number;
}

export interface ErpDailyCloseServiceItemRow {
  erpItemCode: string;
  serviceName: string;
  postedChargeTotalMinor: number;
  postedChargeCount: number;
}

export interface ErpDailyCloseSummary {
  outcome: "READY";
  businessDate: string;
  clinicTimezone: string;
  currency: "CNY";
  dailyCloseContractVersion: typeof erpNextDailyCloseContractVersion;
  postedChargeTotalMinor: number;
  postedChargeCount: number;
  voidedChargeCount: number;
  voidedChargeTotalMinor: number;
  receivedTotalMinor: number;
  outstandingTotalMinor: number;
  refundTotalMinor: number;
  varianceMinor: number;
  varianceAdjusted: false;
  byPaymentMethod: readonly ErpDailyClosePaymentMethodRow[];
  byServiceItem: readonly ErpDailyCloseServiceItemRow[];
  /**
   * 维度二（收付实现制 / 资金自然日口径）：按 ERP posting_date 聚合的
   * 现金钱箱流量。netCashDrawerMinor = cashReceivedMinor - cashRefundMinor - cashExpenseMinor。
   * 实现 writer 必须提供，缺失能力不得伪造（fail-closed）。
   */
  cashReceivedMinor: number;
  cashRefundMinor: number;
  cashExpenseMinor: number;
  netCashDrawerMinor: number;
}

export interface ErpDailyCloseUnknown {
  outcome: "UNKNOWN";
}

export type ErpDailyCloseResult = ErpDailyCloseSummary | ErpDailyCloseUnknown;

export interface ErpNextBillingWriter {
  postInvoice(input: ErpSalesInvoiceInput): Promise<ErpBillingReceipt>;
  queryInvoice(
    input: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined>;
  postPayment(input: ErpPaymentEntryInput): Promise<ErpBillingReceipt>;
  queryPayment(
    input: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined>;
  postRefund(input: ErpRefundEntryInput): Promise<ErpBillingReceipt>;
  queryRefund(
    input: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined>;
  voidInvoice(input: ErpBillingIdentity): Promise<ErpBillingReceipt>;
  queryDailyClose(input: ErpDailyCloseQueryInput): Promise<ErpDailyCloseResult>;
  postExpense?(input: ErpExpenseEntryInput): Promise<ErpBillingReceipt>;
  queryExpense?(
    input: ErpBillingIdentity,
  ): Promise<ErpBillingReceipt | undefined>;
  voidExpense?(input: ErpBillingIdentity): Promise<ErpBillingReceipt>;
}

export type ErpNextBillingWriteErrorCode =
  | "ERPNEXT_BILLING_WRITE_INVALID_INPUT"
  | "ERPNEXT_BILLING_WRITE_UNAVAILABLE"
  | "ERPNEXT_BILLING_WRITE_INVALID_RESPONSE"
  | "ERPNEXT_BILLING_WRITE_UNAUTHORIZED";

export class ErpNextBillingWriteError extends Error {
  constructor(
    readonly code: ErpNextBillingWriteErrorCode,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "ErpNextBillingWriteError";
  }
}
