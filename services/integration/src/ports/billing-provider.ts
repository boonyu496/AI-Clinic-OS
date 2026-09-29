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

/**
 * 支出写入的只读核对结果（VR-029303 修复 #6）。
 * - RECORDED：本地幂等重放命中，支出已确认入账且审计成功；
 * - ERP_POSTED：本地无记录，但 ERP 侧按原键查到已提交凭证；
 * - ERP_OUTCOME_UNKNOWN：ERP 侧查询本身未决；
 * - NOT_FOUND：两边都找不到。注意 NOT_FOUND 不能证明"未写入"，
 *   仅表示无从核实，仍须人工核对 ERP。
 */
export type ExpenseWriteReconciliationStatus =
  "RECORDED" | "ERP_POSTED" | "ERP_OUTCOME_UNKNOWN" | "NOT_FOUND";

export interface ExpenseWriteReconciliation {
  status: ExpenseWriteReconciliationStatus;
  expense?: BillingExpense;
  writerKey?: string;
  clientKey?: string;
  erpDocumentId?: string;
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
  reconcileExpenseByOperationKey(
    context: RequestContext,
    idempotencyKey: string,
  ): Promise<ExpenseWriteReconciliation>;
}
