import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingShellPage } from "./BillingShellPage";

afterEach(() => {
  cleanup();
});

vi.mock("../AppBillingPanel", () => ({
  BillingPanel: ({ encounterId }: { encounterId?: string }) => (
    <div data-testid="app-billing-panel">
      <p className="billing-shell-page__notice">
        {encounterId
          ? "当前收费单绑定本次就诊。切换工作台后可按本接诊恢复收费状态。 收费是经营记录，不是临床记录、处方或发药确认。单价不得手填；作废与退款保留原单，日结差异只显示。"
          : "收费是经营记录，不是临床记录、处方、支付、发药确认或财务报表。此页面不提供收费、作废、支付、退款、发票、税务或库存操作。"}
      </p>
    </div>
  ),
}));

vi.mock("../AppPrescriptionPanel", () => ({
  DispensePanel: ({ encounterId }: { encounterId?: string }) => (
    <div data-testid="dispense-panel">发药面板 {encounterId}</div>
  ),
}));

describe("BillingShellPage deduplication", () => {
  it("renders billing stepper and exactly ONE financial notice without encounterId", () => {
    render(<BillingShellPage onOpenQuickVisit={vi.fn()} />);

    // Billing stepper must be present
    expect(
      screen.getByRole("list", { name: "收费发药流程" }),
    ).toBeInTheDocument();

    // Financial notices: exactly one must be rendered on the entire page
    const notices = screen.getAllByText(/收费是经营记录/);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toHaveTextContent(
      "此页面不提供收费、作废、支付、退款、发票、税务或库存操作",
    );
  });

  it("renders exactly ONE financial notice when bound to an active encounterId", () => {
    render(
      <BillingShellPage
        encounterId="enc-test-123"
        onOpenQuickVisit={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("list", { name: "收费发药流程" }),
    ).toBeInTheDocument();

    const notices = screen.getAllByText(/收费是经营记录/);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toHaveTextContent("当前收费单绑定本次就诊");
  });
});
