import type { BillingCharge, BillingExpense } from "../domain/billing.js";
import type { RequestContext } from "../domain/patient.js";

export interface BillingChargeStore {
  get(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined>;
  listByClinic(context: RequestContext): Promise<BillingCharge[]>;
  save(context: RequestContext, charge: BillingCharge): Promise<void>;
  findIdempotency(
    context: RequestContext,
    operationKey: string,
  ): Promise<string | undefined>;
  saveIdempotency(
    context: RequestContext,
    operationKey: string,
    chargeId: string,
  ): Promise<void>;
  getExpense?(
    context: RequestContext,
    expenseId: string,
  ): Promise<BillingExpense | undefined>;
  listExpensesByClinic?(context: RequestContext): Promise<BillingExpense[]>;
  saveExpense?(context: RequestContext, expense: BillingExpense): Promise<void>;
  deleteExpense?(context: RequestContext, expenseId: string): Promise<void>;
}
