import { describe, expect, it } from "vitest";
import { UnconfiguredBillingProvider } from "./unconfigured-billing-provider.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const operation = {
  ...scope,
  correlationId: "billing-shell-1",
  sourceOperationId: "billing-create-1",
  idempotencyKey: "billing-key-123",
};

async function expectUnconfigured(operationToRun: Promise<unknown>) {
  await expect(operationToRun).rejects.toMatchObject({
    statusCode: 503,
    code: "BILLING_PROVIDER_UNCONFIGURED",
    message: "经营收费来源尚未配置。",
    retryable: false,
  });
}

describe("UnconfiguredBillingProvider", () => {
  it("rejects every contract operation without returning or persisting billing facts", async () => {
    const provider = new UnconfiguredBillingProvider();

    await expectUnconfigured(provider.searchServiceItems(scope, {}));
    await expectUnconfigured(
      provider.createCharge(operation, {
        businessDate: "2026-08-24",
        currency: "CNY",
        lines: [{ serviceItemId: "consultation", quantityDecimal: "1" }],
      }),
    );
    await expectUnconfigured(provider.getCharge(scope, "charge-1"));
    await expectUnconfigured(provider.postCharge(operation, "charge-1"));
    await expectUnconfigured(
      provider.recordPayment(operation, "charge-1", {
        method: "CASH",
        amountMinor: 100,
      }),
    );
    await expectUnconfigured(
      provider.recordRefund(operation, "charge-1", {
        method: "CASH",
        amountMinor: 100,
        reason: "测试退款",
      }),
    );
    await expectUnconfigured(
      provider.voidCharge(operation, "charge-1", { reason: "测试作废" }),
    );
    await expectUnconfigured(
      provider.getDailySummary(scope, { date: "2026-08-24" }),
    );
  });
});
