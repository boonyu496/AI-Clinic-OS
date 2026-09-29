import type { BillingProvider } from "../../ports/billing-provider.js";
import type { TodayBoardReconciliationGateway } from "../../ports/today-task-board-provider.js";
import type { RequestContext } from "../../domain/patient.js";
import { billingDailyCloseContractVersionV2 } from "../../domain/billing.js";

export class BillingProviderReconciliationGateway implements TodayBoardReconciliationGateway {
  constructor(private readonly billingProvider: BillingProvider) {}

  async getReconciliationSummary(
    context: RequestContext,
    businessDate: string,
  ): Promise<{
    varianceMinor: number;
    postedChargeCount: number;
    netCashDrawerMinor: number;
  }> {
    const summary = await this.billingProvider.getDailySummary(context, {
      date: businessDate,
    });
    // Deterministic re-verification of varianceMinor from raw amounts:
    // postedChargeTotalMinor - receivedTotalMinor - outstandingTotalMinor
    const varianceMinor =
      summary.postedChargeTotalMinor -
      summary.receivedTotalMinor -
      summary.outstandingTotalMinor;
    if (
      summary.dailyCloseContractVersion !==
        billingDailyCloseContractVersionV2 ||
      summary.businessDate !== businessDate ||
      !Number.isSafeInteger(summary.netCashDrawerMinor) ||
      !Number.isSafeInteger(summary.cashReceivedMinor) ||
      !Number.isSafeInteger(summary.cashRefundMinor) ||
      !Number.isSafeInteger(summary.cashExpenseMinor) ||
      !Number.isSafeInteger(summary.postedChargeCount) ||
      !Number.isSafeInteger(varianceMinor) ||
      summary.netCashDrawerMinor !==
        summary.cashReceivedMinor -
          summary.cashRefundMinor -
          summary.cashExpenseMinor
    ) {
      throw new Error("Daily close summary is incomplete");
    }
    return {
      varianceMinor,
      postedChargeCount: summary.postedChargeCount,
      netCashDrawerMinor: summary.netCashDrawerMinor,
    };
  }
}
