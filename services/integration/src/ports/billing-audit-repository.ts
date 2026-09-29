export type BillingAuditAction =
  | "BILLING_CHARGE_CREATE"
  | "BILLING_CHARGE_READ"
  | "BILLING_CHARGE_POST"
  | "BILLING_PAYMENT_RECORD"
  | "BILLING_CHARGE_VOID"
  | "BILLING_REFUND_RECORD"
  | "BILLING_DAILY_SUMMARY_READ"
  | "BILLING_OPENING_RECEIVABLE_IMPORT"
  | "BILLING_EXPENSE_RECORD"
  | "BILLING_EXPENSE_VOID"
  | "BILLING_EXPENSE_READ";

export type BillingAuditOutcome = "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface BillingAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: BillingAuditAction;
  outcome: BillingAuditOutcome;
  chargeId?: string;
  paymentId?: string;
  expenseId?: string;
  operationId?: string;
  failureCode?: string;
}

export interface BillingAuditRepository {
  append(input: BillingAuditInput): Promise<void>;
}
