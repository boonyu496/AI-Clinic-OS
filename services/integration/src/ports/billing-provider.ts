import type {
  BillingCharge,
  BillingChargeCreateInput,
  BillingChargeVoidInput,
  BillingOpeningReceivableImportInput,
  BillingPaymentCreateInput,
  BillingRefundCreateInput,
  DailySummary,
  DailySummaryQuery,
  EncounterBillingStatus,
  ServiceItemSearch,
  BillableServiceItem,
  BillingExpense,
  BillingExpenseCreateInput,
  BillingExpenseVoidInput,
  BillingExpenseQuery,
} from "../domain/billing.js";
import type { RequestContext } from "../domain/patient.js";

export interface BillingOperationContext extends RequestContext {
  correlationId: string;
  sourceOperationId: string;
  idempotencyKey: string;
}

export interface BillingProvider {
  searchServiceItems(
    context: RequestContext,
    search: ServiceItemSearch,
  ): Promise<BillableServiceItem[]>;
  createCharge(
    context: BillingOperationContext,
    input: BillingChargeCreateInput,
  ): Promise<BillingCharge>;
  importOpeningReceivable(
    context: BillingOperationContext,
    input: BillingOpeningReceivableImportInput,
  ): Promise<BillingCharge>;
  getCharge(
    context: RequestContext,
    chargeId: string,
  ): Promise<BillingCharge | undefined>;
  getEncounterStatus(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterBillingStatus>;
  postCharge(
    context: BillingOperationContext,
    chargeId: string,
  ): Promise<BillingCharge>;
  recordPayment(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingPaymentCreateInput,
  ): Promise<BillingCharge>;
  recordRefund(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingRefundCreateInput,
  ): Promise<BillingCharge>;
  voidCharge(
    context: BillingOperationContext,
    chargeId: string,
    input: BillingChargeVoidInput,
  ): Promise<BillingCharge>;
  getDailySummary(
    context: RequestContext,
    query: DailySummaryQuery,
  ): Promise<DailySummary>;
  recordExpense(
    context: BillingOperationContext,
    input: BillingExpenseCreateInput,
    actorId: string,
    actorRole: string,
  ): Promise<BillingExpense>;
  listExpenses(
    context: RequestContext,
    query: BillingExpenseQuery,
  ): Promise<BillingExpense[]>;
  voidExpense(
    context: BillingOperationContext,
    expenseId: string,
    input: BillingExpenseVoidInput,
  ): Promise<BillingExpense>;
}
