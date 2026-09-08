export type BillingAuditAction =
  | "BILLING_CHARGE_CREATE"
  | "BILLING_CHARGE_READ"
  | "BILLING_CHARGE_POST"
  | "BILLING_PAYMENT_RECORD";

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
  operationId?: string;
  failureCode?: string;
}

export interface BillingAuditRepository {
  append(input: BillingAuditInput): Promise<void>;
}
