import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingPanel } from "./AppBillingPanel";
import type { BillingCharge, BillingExpense } from "./api/clinic-api";

function jsonResponse(data: unknown, ok = true) {
  return new Response(JSON.stringify(data), {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("BillingPanel G1-04-D extended features", () => {
  it("keeps the original operation key and blocks new billing writes after an unknown outcome", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              serviceItems: [
                {
                  id: "svc-1",
                  serviceCode: "CONSULT",
                  displayName: "诊疗",
                  defaultUnitAmountMinor: 1000,
                  currency: "CNY",
                  active: true,
                },
              ],
            },
          }),
        );
      }
      if (
        String(url).endsWith("/v1/billing/charges") &&
        init?.method === "POST"
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: "BILLING_WRITE_OUTCOME_UNKNOWN",
                message: "结果未决",
              },
            }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    await screen.findByText("经营写入待核对");
    const originalKey = sessionStorage.getItem(
      "clinic-billing-pending-operation-key",
    );
    expect(originalKey).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "创建收费单" }),
    ).not.toBeInTheDocument();

    cleanup();
    render(<BillingPanel />);
    expect(screen.getByText(originalKey!)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          String(url).endsWith("/v1/billing/charges") &&
          init?.method === "POST",
      ),
    ).toHaveLength(1);
  });

  it("clears the operation key and allows retrying after a standard 409 precondition rejection without locking the panel", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              serviceItems: [
                {
                  id: "svc-1",
                  serviceCode: "CONSULT",
                  displayName: "诊疗",
                  defaultUnitAmountMinor: 1000,
                  currency: "CNY",
                  active: true,
                },
              ],
            },
          }),
        );
      }
      if (
        String(url).endsWith("/v1/billing/charges") &&
        init?.method === "POST"
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: "BILLING_CHARGE_STALE",
                message: "单据版本已变更，请刷新后重试",
              },
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    await screen.findByText(/单据版本已变更/);

    // The panel should NOT be bricked into '经营写入待核对'
    expect(screen.queryByText("经营写入待核对")).not.toBeInTheDocument();
    expect(
      sessionStorage.getItem("clinic-billing-pending-operation-key"),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "创建收费单" }),
    ).toBeInTheDocument();
  });

  it("creates a charge with patientId and creditNote, posts it, and displays outstanding balance banner", async () => {
    let currentCharge: BillingCharge = {
      id: "charge-test-1",
      status: "DRAFT",
      settlementStatus: "DRAFT_UNPOSTED",
      currency: "CNY",
      chargeTotalMinor: 5000,
      postedChargeTotalMinor: 0,
      paidTotalMinor: 0,
      refundedTotalMinor: 0,
      outstandingMinor: 5000,
      businessDate: "2026-09-29",
      patientId: "PAT-001",
      creditNote: "村民老张农忙后结清",
      lines: [
        {
          lineId: "line-1",
          serviceItemId: "svc-1",
          serviceCodeSnapshot: "ACU-01",
          serviceNameSnapshot: "针灸治疗",
          erpItemCode: "ACU-01",
          priceListVersion: "v1",
          priceSource: "ERPNEXT_ITEM_PRICE",
          unitAmountMinor: 5000,
          quantityDecimal: "1",
          lineAmountMinor: 5000,
        },
      ],
      payments: [],
      refunds: [],
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              serviceItems: [
                {
                  id: "svc-1",
                  serviceCode: "ACU-01",
                  displayName: "针灸治疗",
                  defaultUnitAmountMinor: 5000,
                  currency: "CNY",
                  active: true,
                },
              ],
            },
          }),
        );
      }
      if (urlStr.endsWith("/v1/billing/charges") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.patientId).toBe("PAT-001");
        expect(body.creditNote).toBe("村民老张农忙后结清");
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      if (urlStr.endsWith("/post") && init?.method === "POST") {
        currentCharge = {
          ...currentCharge,
          status: "POSTED",
          settlementStatus: "UNPAID",
          postedChargeTotalMinor: 5000,
        };
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");

    fireEvent.change(screen.getByLabelText("患者标识"), {
      target: { value: "PAT-001" },
    });
    fireEvent.change(screen.getByLabelText("挂账说明"), {
      target: { value: "村民老张农忙后结清" },
    });

    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));

    await screen.findByText("关联患者：PAT-001");
    expect(
      screen.getByText("挂账说明：村民老张农忙后结清"),
    ).toBeInTheDocument();
    expect(screen.getByText(/草稿未过账/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "过账收费单" }));
    await screen.findByText(/挂账欠款金额：¥50.00/);
    expect(screen.getAllByText(/已过账/).length).toBeGreaterThanOrEqual(1);
  });

  it("records payment with external confirmed method and external reference", async () => {
    let currentCharge: BillingCharge = {
      id: "charge-test-2",
      status: "POSTED",
      settlementStatus: "UNPAID",
      currency: "CNY",
      chargeTotalMinor: 6000,
      postedChargeTotalMinor: 6000,
      paidTotalMinor: 0,
      refundedTotalMinor: 0,
      outstandingMinor: 6000,
      businessDate: "2026-09-29",
      lines: [
        {
          lineId: "line-2",
          serviceItemId: "svc-1",
          serviceCodeSnapshot: "CON-01",
          serviceNameSnapshot: "门诊诊查",
          erpItemCode: "CON-01",
          priceListVersion: "v1",
          priceSource: "ERPNEXT_ITEM_PRICE",
          unitAmountMinor: 6000,
          quantityDecimal: "1",
          lineAmountMinor: 6000,
        },
      ],
      payments: [],
      refunds: [],
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              serviceItems: [
                {
                  id: "svc-1",
                  serviceCode: "CON-01",
                  displayName: "门诊诊查",
                  defaultUnitAmountMinor: 6000,
                  currency: "CNY",
                  active: true,
                },
              ],
            },
          }),
        );
      }
      if (urlStr.endsWith("/v1/billing/charges") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      if (urlStr.endsWith("/payments") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.method).toBe("EXTERNAL_CONFIRMED");
        expect(body.externalChannel).toBe("微信收款码");
        expect(body.externalReference).toBe("WX-20260929-9988");
        expect(body.amountMinor).toBe(2000);

        currentCharge = {
          ...currentCharge,
          paidTotalMinor: 2000,
          outstandingMinor: 4000,
          settlementStatus: "PARTIALLY_PAID",
          payments: [
            {
              paymentId: "pay-1",
              method: "EXTERNAL_CONFIRMED",
              amountMinor: 2000,
              receivedAt: "2026-09-29T10:00:00Z",
              externalChannel: "微信收款码",
              externalReference: "WX-20260929-9988",
            },
          ],
        };
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    await screen.findByText(/挂账欠款金额：¥60.00/);

    // Switch payment method to EXTERNAL_CONFIRMED
    fireEvent.change(screen.getByLabelText("收款方式"), {
      target: { value: "EXTERNAL_CONFIRMED" },
    });

    fireEvent.change(screen.getByLabelText("支付渠道"), {
      target: { value: "微信收款码" },
    });
    fireEvent.change(screen.getByLabelText("外部交易流水号"), {
      target: { value: "WX-20260929-9988" },
    });

    fireEvent.change(screen.getByLabelText("付款金额"), {
      target: { value: "2000" },
    });

    fireEvent.click(screen.getByRole("button", { name: "登记付款" }));

    await screen.findByText(/已收 ¥20.00/);
    expect(screen.getByText(/欠款 ¥40.00/)).toBeInTheDocument();
    expect(screen.getAllByText(/部分收款/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/外部已确认\(微信收款码\)/)).toBeInTheDocument();
  });

  it("registers a daily expense, refreshes the list, and voids the expense", async () => {
    let expenseList: BillingExpense[] = [
      {
        id: "exp-001",
        businessDate: "2026-09-29",
        category: "OFFICE_SUPPLIES",
        amountMinor: 1500,
        currency: "CNY",
        paymentMethod: "CASH",
        payee: "晨光文具",
        description: "门诊处方笺纸张两包",
        status: "RECORDED",
        recordedAt: "2026-09-29T09:00:00Z",
      },
    ];

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/v1/billing/service-items")) {
        return Promise.resolve(jsonResponse({ data: { serviceItems: [] } }));
      }
      if (urlStr.endsWith("/v1/billing/expenses") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.payee).toBe("顺丰速运");
        expect(body.amountMinor).toBe(2300);
        expect(body.category).toBe("COURIER");
        const newExpense = {
          id: "exp-002",
          businessDate: "2026-09-29",
          category: "COURIER" as const,
          amountMinor: 2300,
          currency: "CNY",
          paymentMethod: "CASH" as const,
          payee: "顺丰速运",
          description: "化验样本外送寄递",
          status: "RECORDED" as const,
          recordedAt: "2026-09-29T10:00:00Z",
        };
        expenseList.push(newExpense);
        return Promise.resolve(jsonResponse({ data: { expense: newExpense } }));
      }
      if (
        urlStr.includes("/v1/billing/expenses?") ||
        urlStr.endsWith("/v1/billing/expenses")
      ) {
        return Promise.resolve(
          jsonResponse({ data: { expenses: expenseList } }),
        );
      }
      if (urlStr.includes("/void") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.reason).toBe("金额录入错误");
        expenseList = expenseList.map((e) =>
          e.id === "exp-001"
            ? { ...e, status: "VOIDED" as const, voidReason: "金额录入错误" }
            : e,
        );
        return Promise.resolve(
          jsonResponse({ data: { expense: expenseList[0] } }),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");

    // Load initial list
    fireEvent.click(screen.getByRole("button", { name: "刷新今日支出列表" }));
    await screen.findByText("门诊处方笺纸张两包");
    expect(screen.getByText("晨光文具")).toBeInTheDocument();
    expect(screen.getByText("¥15.00")).toBeInTheDocument();

    // Register a new expense
    fireEvent.change(screen.getByLabelText("支出类别"), {
      target: { value: "COURIER" },
    });
    fireEvent.change(screen.getByLabelText("支出金额"), {
      target: { value: "2300" },
    });
    fireEvent.change(screen.getByLabelText("经手/收款人"), {
      target: { value: "顺丰速运" },
    });
    fireEvent.change(screen.getByLabelText("支出事由"), {
      target: { value: "化验样本外送寄递" },
    });

    fireEvent.click(screen.getByRole("button", { name: "登记日常支出" }));

    await screen.findByText("化验样本外送寄递");
    expect(screen.getByText("顺丰速运")).toBeInTheDocument();
    expect(screen.getByText("¥23.00")).toBeInTheDocument();

    // Void the first expense
    const voidInput = screen.getByLabelText("作废原因-exp-001");
    fireEvent.change(voidInput, { target: { value: "金额录入错误" } });
    const voidButtons = screen.getAllByRole("button", { name: "作废" });
    fireEvent.click(voidButtons[0]!);

    await screen.findByText("已作废(金额录入错误)");
  });

  it("displays upgraded daily summary with expenses, net cash drawer, and category breakdown", async () => {
    const summaryData = {
      businessDate: "2026-09-29",
      clinicTimezone: "Asia/Shanghai",
      currency: "CNY",
      dailyCloseContractVersion: "1.0",
      postedChargeTotalMinor: 10000,
      postedChargeCount: 2,
      voidedChargeCount: 0,
      voidedChargeTotalMinor: 0,
      receivedTotalMinor: 8000,
      outstandingTotalMinor: 2000,
      refundTotalMinor: 500,
      expenseTotalMinor: 1500,
      netCashDrawerMinor: 4000,
      varianceMinor: 0,
      varianceAdjusted: false,
      byPaymentMethod: [
        {
          method: "CASH",
          receivedMinor: 6000,
          refundMinor: 500,
          expenseMinor: 1500,
          netMinor: 4000,
        },
      ],
      byExpenseCategory: [
        {
          category: "OFFICE_SUPPLIES",
          totalMinor: 1500,
          count: 1,
        },
      ],
      byServiceItem: [],
    };

    const fetchMock = vi.fn((url: string) => {
      const urlStr = String(url);
      if (urlStr.includes("/v1/billing/service-items")) {
        return Promise.resolve(jsonResponse({ data: { serviceItems: [] } }));
      }
      if (urlStr.includes("/v1/billing/daily-summary")) {
        return Promise.resolve(
          jsonResponse({ data: { dailySummary: summaryData } }),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");

    fireEvent.click(screen.getByRole("button", { name: "查看今日日结" }));

    await screen.findByText(/已过账 2 笔/);
    expect(screen.getByText(/门诊支出 ¥15.00/)).toBeInTheDocument();
    expect(screen.getByText(/现金钱箱净变动/)).toBeInTheDocument();
    expect(screen.getByText("¥40.00")).toBeInTheDocument();
    expect(screen.getByText(/净收入/)).toBeInTheDocument();
    expect(screen.getAllByText("办公用品").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("1 笔")).toBeInTheDocument();
    expect(screen.getAllByText("¥15.00").length).toBeGreaterThanOrEqual(1);
  });

  it("locks on unknown expense outcome, reconciles read-only by original key, and unlocks after double manual confirm", async () => {
    // VR-029303 修复 #3/#6：未知结果锁定 → 只读核对 → 双重确认人工解锁。
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/v1/billing/service-items")) {
        return Promise.resolve(jsonResponse({ data: { serviceItems: [] } }));
      }
      if (urlStr.endsWith("/v1/billing/expenses") && init?.method === "POST") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: "BILLING_WRITE_OUTCOME_UNKNOWN",
                message: "支出凭证提交结果未决",
              },
            }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (urlStr.includes("/v1/billing/expenses/by-operation-key")) {
        const key = new URL(urlStr, "http://localhost").searchParams.get("key");
        return Promise.resolve(
          jsonResponse({
            data: {
              reconciliation: { status: "NOT_FOUND", clientKey: key },
            },
          }),
        );
      }
      return Promise.resolve(
        jsonResponse({ error: { code: "NOT_FOUND" } }, false),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel />);
    await screen.findByText("经营收费来源已就绪");

    fireEvent.change(screen.getByLabelText("支出类别"), {
      target: { value: "COURIER" },
    });
    fireEvent.change(screen.getByLabelText("支出金额"), {
      target: { value: "2300" },
    });
    fireEvent.change(screen.getByLabelText("经手/收款人"), {
      target: { value: "顺丰速运" },
    });
    fireEvent.change(screen.getByLabelText("支出事由"), {
      target: { value: "化验样本外送寄递" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登记日常支出" }));

    // 锁定：显示待核对页，原操作键保留
    await screen.findByText("经营写入待核对");
    const originalKey = sessionStorage.getItem(
      "clinic-billing-pending-operation-key",
    );
    expect(originalKey).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "登记日常支出" }),
    ).not.toBeInTheDocument();

    // 只读核对：按原键查询，不产生写入
    fireEvent.click(
      screen.getByRole("button", { name: "只读核对支出状态（按原操作键）" }),
    );
    await screen.findByText(/本地与 ERP 侧均未找到该操作键的记录/);
    const reconcileCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/v1/billing/expenses/by-operation-key"),
    );
    expect(reconcileCalls).toHaveLength(1);
    expect(String(reconcileCalls[0]![0])).toContain(
      encodeURIComponent(originalKey!),
    );

    // 双重确认后人工解锁
    const confirmSpy = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true);
    fireEvent.click(
      screen.getByRole("button", { name: "已人工核对，解除锁定" }),
    );
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(
      sessionStorage.getItem("clinic-billing-pending-operation-key"),
    ).toBeNull();
    await screen.findByText("经营收费来源已就绪");
    expect(
      screen.getByRole("button", { name: "登记日常支出" }),
    ).toBeInTheDocument();
  });
});
