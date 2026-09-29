import type { BillingProvider } from "../../ports/billing-provider.js";
import type { TodayBoardReconciliationGateway } from "../../ports/today-task-board-provider.js";
import type { RequestContext } from "../../domain/patient.js";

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
    const netCashDrawerMinor =
      typeof (summary as { netCashDrawerMinor?: unknown })
        .netCashDrawerMinor === "number"
        ? (summary as { netCashDrawerMinor: number }).netCashDrawerMinor
        : 0;
    return {
      varianceMinor,
      postedChargeCount: summary.postedChargeCount,
      netCashDrawerMinor,
    };
  }
}
