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
    fireEvent.click(await screen.findByRole("button", { name: "采购收货" }));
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

    const locationsTab = screen.getByRole("button", { name: "库位管理" });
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

    const purchasingTab = screen.getByRole("button", { name: "采购收货" });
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

    const movesTab = screen.getByRole("button", { name: "库存事务" });
    fireEvent.click(movesTab);

    expect(await screen.findByText("进货操作回执")).toBeInTheDocument();
    expect(
      screen.getByText(/这里只展示本地进货草稿的操作记录，不是 ERP 库存账本/i),
    ).toBeInTheDocument();
  });
});
