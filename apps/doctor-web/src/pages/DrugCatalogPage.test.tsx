import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrugCatalogPage } from "./DrugCatalogPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mockDrug = {
  id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  name: "阿莫西林胶囊",
  genericName: "Amoxicillin Capsules",
  brandName: "修正",
  specification: "0.25 g × 24 粒",
  dosageForm: "胶囊剂",
  category: "抗微生物药",
  baseStockUnit: "盒",
  shelfLocation: "A柜-2层-03格",
  status: "ACTIVE" as const,
  sourceSystem: "LOCAL_MVP" as const,
  createdAt: "2026-08-21T00:00:00.000Z",
  updatedAt: "2026-08-21T01:00:00.000Z",
};

const mockDrugUnregistered = {
  id: "9baa5868-e2ad-4e1a-95b9-85c6f4e0c102",
  name: "布洛芬缓释胶囊",
  genericName: "Ibuprofen Sustained-release Capsules",
  specification: "0.3 g × 20 粒",
  dosageForm: "胶囊剂",
  baseStockUnit: "盒",
  shelfLocation: null,
  status: "ACTIVE" as const,
  sourceSystem: "LOCAL_MVP" as const,
  createdAt: "2026-08-21T00:00:00.000Z",
  updatedAt: "2026-08-21T01:00:00.000Z",
};

describe("DrugCatalogPage and Workbenches", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || "GET";

        if (
          url.includes(`/v1/drugs/${mockDrug.id}`) &&
          !url.includes("inventory-status") &&
          !url.includes("shelf-location")
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                drug: mockDrug,
              },
            }),
          };
        }

        if (
          url.includes(`/v1/drugs/${mockDrugUnregistered.id}`) &&
          !url.includes("inventory-status") &&
          !url.includes("shelf-location")
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                drug: mockDrugUnregistered,
              },
            }),
          };
        }

        if (
          (url.endsWith("/v1/drugs") || url.includes("/v1/drugs?")) &&
          method === "GET"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                drugs: [mockDrug, mockDrugUnregistered],
              },
            }),
          };
        }

        if (url.includes("/inventory-status")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                inventoryStatus: {
                  status: "IN_STOCK",
                  source: { label: "ERPNext" },
                  sourceUpdatedAt: "2026-10-01T00:00:00Z",
                },
              },
            }),
          };
        }

        if (url.includes("/shelf-location") && method === "GET") {
          return {
            ok: true,
            json: async () => ({
              data: {
                record: {
                  drugId: mockDrug.id,
                  shelfLocation: "A柜-2层-03格",
                  displayLocation: "A柜-2层-03格",
                  notes: "初始货位",
                },
              },
            }),
          };
        }

        if (url.includes("/shelf-location") && method === "PUT") {
          const body = JSON.parse(String(init?.body));
          return {
            ok: true,
            json: async () => ({
              data: {
                record: {
                  drugId: mockDrug.id,
                  shelfLocation: body.shelfLocation,
                  displayLocation: body.shelfLocation || "未登记",
                  notes: body.notes,
                },
              },
            }),
          };
        }

        if (
          url.includes("/v1/clinic-admin/drugs/import-draft") &&
          method === "POST"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                rows: [
                  {
                    rowNumber: 1,
                    rawText: "头孢克肟分散片,0.1g*12片,片剂,盒,A柜-1层",
                    name: "头孢克肟分散片",
                    genericName: "Cefixime Dispersible Tablets",
                    specification: "0.1g*12片",
                    dosageForm: "片剂",
                    baseStockUnit: "盒",
                    shelfLocation: "A柜-1层",
                    confidence: 0.95,
                    errors: [],
                    status: "VALID",
                  },
                ],
                totalCount: 1,
                validCount: 1,
              },
            }),
          };
        }

        if (
          url.includes("/v1/clinic-admin/drugs/import-confirm") &&
          method === "POST"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                createdCount: 1,
                items: [
                  {
                    id: "new-import-drug-1",
                    name: "头孢克肟分散片",
                    specification: "0.1g*12片",
                    baseStockUnit: "盒",
                    shelfLocation: "A柜-1层",
                    status: "ACTIVE",
                    sourceSystem: "LOCAL_MVP",
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                ],
              },
            }),
          };
        }

        if (url.endsWith("/v1/clinic-admin/drugs") && method === "POST") {
          const body = JSON.parse(String(init?.body));
          return {
            ok: true,
            json: async () => ({
              data: {
                drug: {
                  id: "new-drug-uuid-1234",
                  ...body,
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              },
            }),
          };
        }

        if (
          url.includes("/v1/clinic-admin/inventory/intake-drafts/draft-001") &&
          method === "GET"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                draft: {
                  id: "draft-001",
                  draftType: "MANUAL",
                  status: "DRAFT",
                  warehouseCode: "Stores - TC",
                  supplierName: "国药控股",
                  lines: [
                    {
                      id: "line-1",
                      rowNumber: 1,
                      drugName: "阿莫西林胶囊",
                      erpItemCode: "ITEM-AMX",
                      specification: "0.25g*24粒",
                      manufacturer: "合成药厂",
                      batchId: "LOT20261001",
                      expiryDate: "2028-10-01",
                      quantity: "50",
                      uom: "盒",
                      unitPrice: "12.50",
                      shelfLocation: "A柜-2层-03格",
                      confidence: 1.0,
                      matchStatus: "MATCHED",
                      errors: [],
                    },
                  ],
                  idempotencyKey: "test-idem",
                  createdAt: "2026-10-05T00:00:00Z",
                  updatedAt: "2026-10-05T00:00:00Z",
                },
              },
            }),
          };
        }

        if (
          url.includes("/v1/clinic-admin/inventory/intake-drafts") &&
          method === "GET"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                drafts: [
                  {
                    id: "draft-001",
                    draftType: "MANUAL",
                    status: "DRAFT",
                    warehouseCode: "Stores - TC",
                    supplierName: "国药控股",
                    lines: [
                      {
                        id: "line-1",
                        rowNumber: 1,
                        drugName: "阿莫西林胶囊",
                        erpItemCode: "ITEM-AMX",
                        batchId: "LOT20261001",
                        expiryDate: "2028-10-01",
                        quantity: "50",
                        uom: "盒",
                        unitPrice: "12.50",
                        shelfLocation: "A柜-2层-03格",
                        confidence: 1.0,
                        matchStatus: "MATCHED",
                        errors: [],
                      },
                    ],
                    idempotencyKey: "test-idem",
                    createdAt: "2026-10-05T00:00:00Z",
                    updatedAt: "2026-10-05T00:00:00Z",
                  },
                ],
              },
            }),
          };
        }

        if (
          url.includes("/v1/clinic-admin/inventory/intake-post") &&
          method === "POST"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                receipt: {
                  draftId: "draft-001",
                  erpStockEntryId: "STE-2026-0001",
                  status: "POSTED",
                  warehouseCode: "Stores - TC",
                  lineCount: 1,
                  postedAt: new Date().toISOString(),
                  correlationId: "corr-1234",
                },
              },
            }),
          };
        }

        return {
          ok: false,
          status: 404,
          json: async () => ({ error: "Not Found" }),
        };
      }),
    );
  });

  it("can reach older receiving drafts beyond the first twenty records", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/inventory/intake-drafts?")) {
          const older = url.includes("offset=20");
          const drafts = Array.from({ length: older ? 1 : 21 }, (_, index) => ({
            id: `draft-${older ? 20 : index}`,
            draftType: "MANUAL",
            status: "DRAFT",
            warehouseCode: "Stores - TC",
            supplierName: older ? "待续办的旧单" : `近期供货-${index}`,
            lines: [],
            idempotencyKey: `key-${older ? 20 : index}`,
            createdAt: "2026-10-01T00:00:00Z",
            updatedAt: "2026-10-01T00:00:00Z",
          }));
          return new Response(JSON.stringify({ data: { drafts } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return originalFetch(input, init);
      }),
    );
    render(<DrugCatalogPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "采购收货" }));
    await screen.findByText("供应商：近期供货-0");
    expect(screen.queryByText("供应商：近期供货-20")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "更早记录" }));
    await screen.findByText("供应商：待续办的旧单");
    expect(screen.getByText("第 2 页")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更早记录" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "较新记录" }));
    await screen.findByText("供应商：近期供货-0");
    expect(screen.getByText("第 1 页")).toBeInTheDocument();
  });

  it("renders drug catalog list and selects drug with shelf location", async () => {
    render(<DrugCatalogPage />);

    expect(await screen.findByText("阿莫西林胶囊")).toBeInTheDocument();
    expect(screen.getByText("布洛芬缓释胶囊")).toBeInTheDocument();

    // Check shelf location displayed in list
    expect(screen.getByText("A柜-2层-03格")).toBeInTheDocument();
    expect(screen.getByText("未登记")).toBeInTheDocument();

    // Click 查看详情
    const detailButtons = screen.getAllByRole("button", { name: "查看详情" });
    fireEvent.click(detailButtons[0]!);

    // Detail card should display drug info and shelf location
    expect(
      await screen.findByRole("heading", { name: "阿莫西林胶囊" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin Capsules")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "修改货位" }),
    ).toBeInTheDocument();
  });

  it("opens manual drug entry dialog and submits with human confirmation", async () => {
    render(<DrugCatalogPage />);

    const manualBtn = await screen.findByRole("button", {
      name: "+ 手动录入药品资料",
    });
    fireEvent.click(manualBtn);

    expect(
      screen.getByRole("heading", { name: "手动录入药品资料" }),
    ).toBeInTheDocument();

    // Fill form
    fireEvent.change(screen.getByPlaceholderText("例如：阿莫西林胶囊"), {
      target: { value: "头孢克肟分散片" },
    });
    fireEvent.change(screen.getByPlaceholderText("盒 / 瓶 / 支"), {
      target: { value: "盒" },
    });
    fireEvent.change(screen.getByPlaceholderText("例如：A柜-2层-03格"), {
      target: { value: "C柜-1层" },
    });
    expect(
      screen.getByPlaceholderText("新药品留空，系统自动生成"),
    ).not.toBeRequired();

    // Check confirmation checkbox
    const confirmCheck = screen.getByRole("checkbox");
    fireEvent.click(confirmCheck);

    const submitBtn = screen.getByRole("button", { name: "确认录入建档" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "手动录入药品资料" }),
      ).not.toBeInTheDocument();
    });
  });

  it("switches to locations tab and shows shelf locations workbench", async () => {
    render(<DrugCatalogPage />);

    const locationsTab = screen.getByRole("tab", { name: "库位管理" });
    fireEvent.click(locationsTab);

    expect(
      await screen.findByText("物理货位维护（柜/层/格）"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/物理货位仅供医生与护士日常快速定位查找药品/i),
    ).toBeInTheDocument();

    // Should list both drugs and their shelf locations
    expect(screen.getByText("阿莫西林胶囊")).toBeInTheDocument();
    expect(screen.getByText("A柜-2层-03格")).toBeInTheDocument();
  });

  it("switches to purchasing tab without offering fake ERP posting", async () => {
    render(<DrugCatalogPage />);

    const purchasingTab = screen.getByRole("tab", { name: "采购收货" });
    fireEvent.click(purchasingTab);

    expect(await screen.findByText("采购进货入库工作台")).toBeInTheDocument();
    expect(
      screen.getByText(/当前可保留草稿，草稿不会增加库存/i),
    ).toBeInTheDocument();

    // Click draft item in left list
    const draftItem = await screen.findByText("手动录入");
    fireEvent.click(draftItem);

    // Detail should render
    expect(await screen.findByText("LOT20261001")).toBeInTheDocument();
    expect(screen.getByText("0.25g*24粒")).toBeInTheDocument();
    expect(screen.getByText("合成药厂")).toBeInTheDocument();
    expect(screen.queryByText("ITEM-AMX")).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "正式入库暂未接通" }),
    ).toBeDisabled();
    expect(screen.queryByText("过账成功！")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "继续核对资料" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "第 1 行 药品名称" }),
    ).toHaveValue("阿莫西林胶囊");
    expect(screen.getByRole("textbox", { name: "第 1 行 批号" })).toHaveValue(
      "LOT20261001",
    );
  });

  it("opens import dialog, parses spreadsheet draft, and confirms import with human verification", async () => {
    render(<DrugCatalogPage />);

    const importBtn = await screen.findByRole("button", {
      name: "批量建档 (CSV / 已识别文本)",
    });
    fireEvent.click(importBtn);

    expect(
      screen.getByRole("heading", { name: "表格或照片导入药品资料" }),
    ).toBeInTheDocument();

    // Type text into textarea
    const textarea =
      screen.getByPlaceholderText(/药品名称,规格,剂型,包装单位,摆放货位/i);
    fireEvent.change(textarea, {
      target: { value: "头孢克肟分散片,0.1g*12片,片剂,盒,A柜-1层" },
    });

    // Click parse
    const parseBtn = screen.getByRole("button", { name: "预览并核对" });
    fireEvent.click(parseBtn);

    // Preview table should render
    expect(await screen.findByText("95%")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "第 1 行 药品名称" }),
    ).toHaveValue("头孢克肟分散片");

    expect(
      screen.getByRole("textbox", { name: "第 1 行 内部编号" }),
    ).toHaveAttribute("readonly");
    expect(
      screen.getByRole("button", { name: "确认导入所选 (1项)" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /本人已核验/ }));

    // Click confirm import
    const confirmBtn = screen.getByRole("button", { name: /确认导入所选/ });
    fireEvent.click(confirmBtn);

    // Success screen
    expect(await screen.findByText("批量建档成功")).toBeInTheDocument();
    expect(screen.getByText(/成功创建/)).toBeInTheDocument();
  });

  it("switches to stock moves tab and displays ERP stock movements", async () => {
    render(<DrugCatalogPage />);

    const movesTab = screen.getByRole("tab", { name: "库存事务" });
    fireEvent.click(movesTab);

    expect(await screen.findByText("进货操作回执")).toBeInTheDocument();
    expect(
      screen.getByText(/这里只展示本地进货草稿的操作记录，不是 ERP 库存账本/i),
    ).toBeInTheDocument();
  });

  it("supports ARIA tab keyboard navigation and highlights selected drug in list", async () => {
    render(<DrugCatalogPage />);

    const catalogTab = await screen.findByRole("tab", { name: "药品资料" });
    const locationsTab = screen.getByRole("tab", { name: "库位管理" });
    expect(catalogTab).toHaveAttribute("aria-selected", "true");
    expect(locationsTab).toHaveAttribute("aria-selected", "false");

    // Arrow navigation
    fireEvent.keyDown(catalogTab, { key: "ArrowRight" });
    expect(locationsTab).toHaveAttribute("aria-selected", "true");
    expect(
      await screen.findByText("物理货位维护（柜/层/格）"),
    ).toBeInTheDocument();

    // Arrow back
    fireEvent.keyDown(locationsTab, { key: "ArrowLeft" });
    expect(catalogTab).toHaveAttribute("aria-selected", "true");

    // Click drug list item to select
    const amxItem = (await screen.findByText("阿莫西林胶囊")).closest("li");
    expect(amxItem).not.toHaveClass("is-selected");
    fireEvent.click(amxItem!);
    expect(
      await screen.findByRole("heading", { name: "阿莫西林胶囊" }),
    ).toBeInTheDocument();
    expect(amxItem).toHaveClass("is-selected");
  });

  it("renders detail danger zone and supports empty stock moves navigation to purchasing", async () => {
    render(<DrugCatalogPage />);

    // Select drug and verify detail card structure
    const amxItem = (await screen.findByText("阿莫西林胶囊")).closest("li");
    fireEvent.click(amxItem!);
    expect(
      await screen.findByRole("button", { name: "修改货位" }),
    ).toBeInTheDocument();
    expect(screen.getByText("停用或归档管理（受控操作）")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "停用此药品（需 ERP 管理权限）" }),
    ).toBeDisabled();

    // Navigate to stock moves tab
    const movesTab = screen.getByRole("tab", { name: "库存事务" });
    fireEvent.click(movesTab);

    // Empty state and quick action
    expect(await screen.findByText("暂无本地进货操作回执")).toBeInTheDocument();
    const toPurchasingBtn = screen.getByRole("button", {
      name: "前往采购收货",
    });
    fireEvent.click(toPurchasingBtn);

    // Should switch to purchasing tab
    expect(await screen.findByText("采购进货入库工作台")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "采购收货" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("renders header badges for pending drafts and unassigned shelves, and navigates correctly (B-13)", async () => {
    render(<DrugCatalogPage />);

    // Wait for drugs and draft badges to load
    const pendingDraftBadge = await screen.findByRole("button", {
      name: /待复核草稿 1 项/,
    });
    expect(pendingDraftBadge).toBeInTheDocument();
    expect(pendingDraftBadge).toHaveClass("drug-header-badge--warning");

    const unassignedShelfBadge = await screen.findByRole("button", {
      name: /未登记货位 1 种/,
    });
    expect(unassignedShelfBadge).toBeInTheDocument();
    expect(unassignedShelfBadge).toHaveClass("drug-header-badge--neutral");

    // Click pending draft badge should navigate to purchasing tab
    fireEvent.click(pendingDraftBadge);
    expect(await screen.findByText("采购进货入库工作台")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "采购收货" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Click unassigned shelf badge should navigate to locations tab
    fireEvent.click(unassignedShelfBadge);
    expect(
      await screen.findByText("物理货位维护（柜/层/格）"),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "库位管理" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("prioritizes AI intake button and highlights pending drafts in intake workbench (B-14, B-15)", async () => {
    render(<DrugCatalogPage />);

    const purchasingTab = screen.getByRole("tab", { name: "采购收货" });
    fireEvent.click(purchasingTab);

    // AI Intake button is present with primary variant and correct accessible label
    const aiIntakeBtn = await screen.findByRole("button", {
      name: "解析进货草稿 (CSV / 已识别文本)",
    });
    expect(aiIntakeBtn).toBeInTheDocument();
    expect(aiIntakeBtn.textContent).toContain("✨ 智能解析进货");

    // Manual intake button is secondary
    const manualBtn = screen.getByRole("button", { name: "手动录入进货单" });
    expect(manualBtn).toBeInTheDocument();

    // Pending draft item has pending highlight class
    const pendingBadge = await screen.findByText("待复核草稿");
    const pendingDraftItem = pendingBadge.closest("li");
    expect(pendingDraftItem).toHaveClass("drug-draft-list-item--pending");
  });

  it("renders seamlessly across different font-scale levels (B-16)", async () => {
    const scales = ["standard", "large", "extra-large"];
    for (const scale of scales) {
      document.documentElement.setAttribute("data-font-scale", scale);
      const { unmount } = render(<DrugCatalogPage />);

      expect(await screen.findByText("药品目录")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "+ 手动录入药品资料" }),
      ).toBeInTheDocument();

      unmount();
    }
    document.documentElement.removeAttribute("data-font-scale");
  });
  it("excludes cancelled drafts from pending work", async () => {
    const delegate = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        if (String(input).includes("/intake-drafts?"))
          return {
            ok: true,
            json: async () => ({
              data: { drafts: [{ id: "cancelled", status: "CANCELLED" }] },
            }),
          } as Response;
        return delegate(input, init);
      }),
    );
    render(<DrugCatalogPage />);
    await screen.findByText("阿莫西林胶囊");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /待复核草稿 1 项/ }),
      ).not.toBeInTheDocument(),
    );
  });
  it("labels the scope of a truncated pending count", async () => {
    const delegate = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        if (String(input).includes("/intake-drafts?"))
          return {
            ok: true,
            json: async () => ({
              data: {
                drafts: Array.from({ length: 50 }, (_, i) => ({
                  id: String(i),
                  status: "DRAFT",
                })),
              },
            }),
          } as Response;
        return delegate(input, init);
      }),
    );
    render(<DrugCatalogPage />);
    const badge = await screen.findByRole("button", {
      name: /待复核草稿 50 项/,
    });
    expect(badge).toHaveTextContent(/近期|最近|仅/);
  });

  it("shows degraded pending indicators when the read fails", async () => {
    const delegate = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        if (String(input).includes("/intake-drafts?"))
          throw new Error("read unavailable");
        return delegate(input, init);
      }),
    );
    render(<DrugCatalogPage />);
    expect(
      await screen.findByText("待复核草稿指标暂不可用"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /待复核草稿/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+ 手动录入药品资料" }),
    ).toBeEnabled();
  });
  it("refreshes pending indicators after the intake workbench reloads records", async () => {
    const delegate = globalThis.fetch;
    let changed = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/intake-drafts?")) {
          if (url.includes("limit=21")) changed = true;
          return new Response(
            JSON.stringify({
              data: {
                drafts: changed ? [] : [{ id: "pending", status: "DRAFT" }],
              },
            }),
            { status: 200 },
          );
        }
        return delegate(input, init);
      }),
    );
    render(<DrugCatalogPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: /待复核草稿 1 项/ }),
    );
    await screen.findByText("暂无进货草稿或过账单据。点击上方按钮新建进货单。");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /待复核草稿 1 项/ }),
      ).not.toBeInTheDocument(),
    );
  });
  it("keeps import actions outside the scrolling body without bypassing confirmation", async () => {
    render(<DrugCatalogPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "批量建档 (CSV / 已识别文本)" }),
    );
    const textarea = screen.getByPlaceholderText(/药品名称,规格,剂型,包装单位/);
    fireEvent.change(textarea, { target: { value: "受控合成数据" } });
    const preview = screen.getByRole("button", { name: "预览并核对" });
    expect(preview.closest(".drug-catalog-import-dialog__body")).toBeNull();
    fireEvent.click(preview);
    const confirm = await screen.findByRole("button", { name: /确认导入所选/ });
    expect(confirm.closest(".drug-dialog-footer")).not.toBeNull();
    expect(confirm.closest(".drug-catalog-import-dialog__body")).toBeNull();
    expect(confirm).toBeDisabled();
  });
  it("supports Home End wraparound and a focusable tab panel", async () => {
    render(<DrugCatalogPage />);
    const first = screen.getByRole("tab", { name: "药品资料" });
    fireEvent.keyDown(first, { key: "End" });
    const last = screen.getByRole("tab", { name: "库存事务" });
    expect(last).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "Home" });
    expect(first).toHaveAttribute("aria-selected", "true");
  });
});
