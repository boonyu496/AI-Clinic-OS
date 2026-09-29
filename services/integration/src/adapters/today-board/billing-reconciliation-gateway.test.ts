import { describe, expect, it, vi } from "vitest";
import type { BillingProvider } from "../../ports/billing-provider.js";
import { BillingProviderReconciliationGateway } from "./billing-reconciliation-gateway.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const summary = {
  businessDate: "2026-09-10",
  dailyCloseContractVersion: "aci0293-daily-close-v2",
  postedChargeTotalMinor: 10_000,
  receivedTotalMinor: 8_000,
  outstandingTotalMinor: 2_000,
  postedChargeCount: 1,
  cashReceivedMinor: 8_000,
  cashRefundMinor: 500,
  cashExpenseMinor: 2_500,
  netCashDrawerMinor: 5_000,
};

function gateway(value: unknown) {
  const getDailySummary = vi.fn().mockResolvedValue(value);
  return {
    gateway: new BillingProviderReconciliationGateway({
      getDailySummary,
    } as unknown as BillingProvider),
    getDailySummary,
  };
}

describe("billing reconciliation gateway", () => {
  it("recomputes accrual variance and accepts independently sourced cash flow", async () => {
    const fixture = gateway({ ...summary, varianceMinor: 999 });
    await expect(
      fixture.gateway.getReconciliationSummary(scope, "2026-09-10"),
    ).resolves.toEqual({
      varianceMinor: 0,
      postedChargeCount: 1,
      netCashDrawerMinor: 5_000,
    });
    expect(fixture.getDailySummary).toHaveBeenCalledWith(scope, {
      date: "2026-09-10",
    });
  });

  it.each([
    {
      name: "missing cash field",
      value: { ...summary, netCashDrawerMinor: undefined },
    },
    {
      name: "inconsistent cash flow",
      value: { ...summary, netCashDrawerMinor: 0 },
    },
    {
      name: "legacy contract",
      value: {
        ...summary,
        dailyCloseContractVersion: "aci0130-daily-close-v1",
      },
    },
    {
      name: "wrong business date",
      value: { ...summary, businessDate: "2026-09-09" },
    },
  ])("refuses $name instead of fabricating zero", async ({ value }) => {
    await expect(
      gateway(value).gateway.getReconciliationSummary(scope, "2026-09-10"),
    ).rejects.toThrow("Daily close summary is incomplete");
  });

  it("propagates a source timeout for the board to report UNAVAILABLE", async () => {
    const getDailySummary = vi.fn().mockRejectedValue(new Error("timeout"));
    const subject = new BillingProviderReconciliationGateway({
      getDailySummary,
    } as unknown as BillingProvider);
    await expect(
      subject.getReconciliationSummary(scope, "2026-09-10"),
    ).rejects.toThrow("timeout");
  });
});
