import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrugErpMappingPanel as MappingPanel } from "./AppDrugErpMappingPanel";
let DrugErpMappingPanel: typeof MappingPanel;
beforeEach(async () => {
  sessionStorage.clear();
  vi.resetModules();
  ({ DrugErpMappingPanel } = await import("./AppDrugErpMappingPanel"));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const drug = {
  id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  name: "合成药品甲",
  specification: "5mg × 12片",
  inventoryItemCode: "SYNTH-A",
  baseStockUnit: "片",
  status: "ACTIVE",
  sourceSystem: "LOCAL_MVP",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const basis = {
  erpItemCode: "SYNTH-A",
  baseStockUnit: "片",
  dispensingUnit: "tablet",
  sourceUnit: "片",
  factorToBase: "1",
  unitConversionVersion: "synthetic-uom-v2",
  confirmationRequired: true,
};
const mapping = {
  id: "map-1",
  catalogItemId: drug.id,
  specification: drug.specification,
  ...basis,
  status: "ACTIVE",
  mappingVersion: 1,
  confirmedAt: "2026-10-13T00:00:00Z",
};
function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status });
}
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function setup(
  overrides: {
    basis?: () => Promise<Response>;
    write?: () => Promise<Response>;
    list?: () => Promise<Response>;
    search?: () => Promise<Response>;
    deactivate?: () => Promise<Response>;
  } = {},
) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/unit-basis?"))
        return overrides.basis?.() ?? response({ data: basis });
      if (url.includes("/v1/drugs?"))
        return overrides.search?.() ?? response({ data: { drugs: [drug] } });
      if (url.includes("/deactivate"))
        return (
          overrides.deactivate?.() ??
          response({ data: { mapping: { ...mapping, status: "INACTIVE" } } })
        );
      if (init?.method === "PUT")
        return overrides.write?.() ?? response({ data: { mapping } });
      return overrides.list?.() ?? response({ data: { mappings: [] } });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<DrugErpMappingPanel />);
  return fetchMock;
}
async function selectDrug() {
  await screen.findByRole("textbox", { name: "检索本诊所临床药品" });
  fireEvent.change(screen.getByLabelText("检索本诊所临床药品"), {
    target: { value: "合成" },
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "选择 合成药品甲" }),
  );
}
async function readyBasis() {
  await selectDrug();
  fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
  await screen.findByText("依据已读取 · 待人工确认");
}
function confirm() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "确认映射" }));
}

describe("unit basis and recovery", () => {
  it("does not show an uncertain save when storage blocked this request before sending", async () => {
    const fetchMock = setup();
    await readyBasis();
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("FULL");
      });
    confirm();
    await screen.findByText("恢复记录无法可靠读取或保存，暂不能修改对应");
    await screen.findByText(/本次未发送对应请求/);
    expect(
      screen.queryByText("保存结果尚未确认，请勿重复提交"),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(0);
    expect(
      sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
    ).toBeNull();
    for (const text of [
      "原操作待核实",
      "页面刷新不会解锁",
      "按原审计核查",
      "追查原请求",
      "查看核查编号",
    ])
      expect(screen.queryByText(new RegExp(text))).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "读取单位依据" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("依据已读取 · 待人工确认");
    confirm();
    await waitFor(() => expect(storage).toHaveBeenCalledTimes(2));
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(0);
    storage.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("依据已读取 · 待人工确认");
    confirm();
    await screen.findByText(/合成药品甲的对应已保存/);
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(1);
    expect(
      screen.queryByText("恢复记录无法可靠读取或保存，暂不能修改对应"),
    ).not.toBeInTheDocument();
  });
  it("shows an unsent deactivation without an audit nonce and rechecks storage on the next human action", async () => {
    const fetchMock = setup({
      list: () => Promise.resolve(response({ data: { mappings: [mapping] } })),
    });
    fireEvent.click(await screen.findByText("已确认对应（1项）"));
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("FULL");
      });
    fireEvent.click(screen.getByRole("button", { name: "停用" }));
    await screen.findByText(/本次未发送对应请求/);
    for (const text of [
      "原操作待核实",
      "页面刷新不会解锁",
      "按原审计核查",
      "追查原请求",
      "查看核查编号",
    ])
      expect(screen.queryByText(new RegExp(text))).not.toBeInTheDocument();
    expect(
      sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
    ).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "POST"),
    ).toHaveLength(0);
    storage.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "只读核对已确认列表" }));
    await screen.findByRole("button", { name: "停用" });
    fireEvent.click(screen.getByRole("button", { name: "停用" }));
    await screen.findByText(/停用已保存。发药时/);
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "POST"),
    ).toHaveLength(1);
  });
  it("keeps uncertainty across unmount/reload and does not unlock on an exact current list", async () => {
    let written = false;
    const fetchMock = setup({
      write: () => {
        written = true;
        return Promise.reject(new TypeError("Failed to fetch"));
      },
      list: () =>
        Promise.resolve(
          response({ data: { mappings: written ? [mapping] : [] } }),
        ),
    });
    await readyBasis();
    confirm();
    await screen.findByText("上次对应操作结果待核实");
    cleanup();
    vi.resetModules();
    ({ DrugErpMappingPanel } = await import("./AppDrugErpMappingPanel"));
    render(<DrugErpMappingPanel />);
    await screen.findByLabelText("检索本诊所临床药品");
    expect(screen.getByText("上次对应操作结果待核实")).toBeInTheDocument();
    expect(screen.getByLabelText("检索本诊所临床药品")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "只读核对已确认列表" }));
    await screen.findByText("已确认对应（1项）");
    fireEvent.click(screen.getByText("已确认对应（1项）"));
    expect(screen.getByRole("button", { name: "停用" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(1);
  });
  it("displays corrupt recovery state and permits only current-list reads", async () => {
    sessionStorage.setItem("clinic.drug-erp-mapping-write-gate.v1", "{broken");
    cleanup();
    vi.resetModules();
    ({ DrugErpMappingPanel } = await import("./AppDrugErpMappingPanel"));
    setup();
    await screen.findByLabelText("检索本诊所临床药品");
    expect(
      screen.getByText("恢复记录无法可靠读取或保存，暂不能修改对应"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "只读核对已确认列表" }),
    ).toBeEnabled();
    expect(screen.getByLabelText("检索本诊所临床药品")).toBeDisabled();
    expect(
      sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
    ).toBe("{broken");
  });
  it.each([
    "库存商品编码（由目录带入）",
    "药品规格（请核对）",
    "检索本诊所临床药品",
  ])("invalidates acknowledgment and basis on %s changes", async (label) => {
    setup();
    await readyBasis();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: "changed" },
    });
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    expect(
      screen.queryByText("依据已读取 · 待人工确认"),
    ).not.toBeInTheDocument();
  });
  it("discards a late basis response after SKU changes and requires a fresh read", async () => {
    const late = deferred();
    const fetchMock = setup({ basis: () => late.promise });
    await selectDrug();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes("unit-basis")),
      ).toBe(true),
    );
    fireEvent.change(screen.getByLabelText("库存商品编码（由目录带入）"), {
      target: { value: "SYNTH-B" },
    });
    await act(async () => {
      late.resolve(response({ data: basis }));
    });
    expect(
      screen.queryByText("依据已读取 · 待人工确认"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
  });
  it("discards a late search result after changing the query", async () => {
    const late = deferred();
    let count = 0;
    setup({
      search: () =>
        ++count === 1
          ? late.promise
          : Promise.resolve(response({ data: { drugs: [] } })),
    });
    await screen.findByLabelText("检索本诊所临床药品");
    fireEvent.change(screen.getByLabelText("检索本诊所临床药品"), {
      target: { value: "旧" },
    });
    await waitFor(() => expect(count).toBe(1));
    fireEvent.change(screen.getByLabelText("检索本诊所临床药品"), {
      target: { value: "新" },
    });
    await screen.findByText("没有找到匹配药品，请核对名称或更换关键词。");
    await act(async () => late.resolve(response({ data: { drugs: [drug] } })));
    expect(
      screen.queryByRole("button", { name: "选择 合成药品甲" }),
    ).not.toBeInTheDocument();
  });
  it("does not reuse acknowledgment while re-reading", async () => {
    const late = deferred();
    let count = 0;
    setup({
      basis: () =>
        ++count === 1
          ? Promise.resolve(response({ data: basis }))
          : late.promise,
    });
    await readyBasis();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "重新读取单位依据" }));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    await act(async () => late.resolve(response({ data: basis })));
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
  });
  it("preserves selection on missing clinical profile and allows explicit retry", async () => {
    let count = 0;
    setup({
      basis: () =>
        Promise.resolve(
          ++count === 1
            ? response(
                {
                  error: {
                    code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
                    message: "临床单位未建立",
                  },
                },
                409,
              )
            : response({ data: basis }),
        ),
    });
    await selectDrug();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("单位依据未建立，不能确认对应");
    expect(screen.getByLabelText("库存商品编码（由目录带入）")).toHaveValue(
      "SYNTH-A",
    );
    expect(screen.getByRole("checkbox")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("依据已读取 · 待人工确认");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
  it("blocks stale submit after server version rejection and needs a new acknowledgment", async () => {
    const fetchMock = setup({
      write: () =>
        Promise.resolve(
          response(
            {
              error: {
                code: "DRUG_ERP_UNIT_BASIS_MISMATCH",
                message: "单位依据已变化，未保存对应。",
              },
            },
            409,
          ),
        ),
    });
    await readyBasis();
    confirm();
    await screen.findByText("单位依据已变化，未保存对应。");
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("依据已读取 · 待人工确认");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(1);
  });
  it("reports saved mapping separately from refresh failure and prevents replay", async () => {
    let lists = 0;
    const fetchMock = setup({
      list: () =>
        Promise.resolve(
          ++lists === 1
            ? response({ data: { mappings: [] } })
            : response(
                { error: { code: "UNAVAILABLE", message: "列表不可用" } },
                503,
              ),
        ),
    });
    await readyBasis();
    confirm();
    await screen.findByText(/对应已保存，但已确认列表暂时无法刷新/);
    expect(screen.getByText(/合成药品甲的对应已保存/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    expect(
      fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
    ).toHaveLength(1);
  });
  it.each(["transport", "invalid receipt"])(
    "blocks repeated writes after %s even if list recovers",
    async (failure) => {
      const fetchMock = setup({
        write: () =>
          failure === "transport"
            ? Promise.reject(new TypeError("Failed to fetch"))
            : Promise.resolve(
                response({
                  data: { mapping: { ...mapping, erpItemCode: "OTHER" } },
                }),
              ),
      });
      await readyBasis();
      confirm();
      await screen.findByText("保存结果尚未确认，请勿重复提交");
      fireEvent.click(
        screen.getByRole("button", { name: "重新读取已确认列表" }),
      );
      await waitFor(() =>
        expect(
          fetchMock.mock.calls.filter(([, i]) => !i?.method).length,
        ).toBeGreaterThan(3),
      );
      expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
      expect(
        screen.getByLabelText("库存商品编码（由目录带入）"),
      ).toBeDisabled();
      expect(
        fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT"),
      ).toHaveLength(1);
    },
  );
  it("recovers from initial list failure without fabricating an empty list", async () => {
    let count = 0;
    setup({
      list: () =>
        Promise.resolve(
          ++count === 1
            ? response(
                { error: { code: "UNAVAILABLE", message: "列表暂不可用" } },
                503,
              )
            : response({ data: { mappings: [] } }),
        ),
    });
    await screen.findByText("药品映射暂不可用");
    expect(
      screen.queryByLabelText("检索本诊所临床药品"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重新读取列表" }));
    await screen.findByLabelText("检索本诊所临床药品");
  });
  it("keeps deactivation saved when list refresh fails and hides stale actions", async () => {
    let count = 0;
    setup({
      list: () =>
        Promise.resolve(
          ++count === 1
            ? response({ data: { mappings: [mapping] } })
            : response(
                { error: { code: "UNAVAILABLE", message: "列表暂不可用" } },
                503,
              ),
        ),
    });
    fireEvent.click(await screen.findByText("已确认对应（1项）"));
    fireEvent.click(screen.getByRole("button", { name: "停用" }));
    await screen.findByText(
      "停用已保存，但列表暂时无法刷新。请重新读取列表，勿重复停用。",
    );
    expect(
      screen.queryByRole("button", { name: "停用" }),
    ).not.toBeInTheDocument();
  });
});

describe("DrugErpMappingPanel", () => {
  it("requires an explicit human confirmation before writing a mapping", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/clinic-admin/drug-erp-mappings") && !init?.method) {
        return {
          ok: true,
          json: async () => ({ data: { mappings: [] } }),
        };
      }
      if (url.includes("/v1/drugs?")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              drugs: [
                {
                  id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                  name: "阿莫西林胶囊",
                  specification: "0.25 g × 24 粒",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  inventoryItemCode: "ACI0146-SYNTH-DRUG",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                },
              ],
            },
          }),
        };
      }
      if (url.includes("/unit-basis?")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              erpItemCode: "ACI0146-SYNTH-DRUG",
              baseStockUnit: "片",
              dispensingUnit: "tablet",
              unitConversionVersion: "synthetic-uom-v1",
              sourceUnit: "片",
              factorToBase: "1",
              confirmationRequired: true,
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            mapping: {
              id: "map-1",
              catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
              erpItemCode: "ACI0146-SYNTH-DRUG",
              specification: "0.25 g × 24 粒",
              baseStockUnit: "片",
              dispensingUnit: "tablet",
              unitConversionVersion: "synthetic-uom-v1",
              status: "ACTIVE",
              mappingVersion: 1,
              confirmedAt: "2026-09-14T00:00:00.000Z",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DrugErpMappingPanel />);
    await screen.findByText("已确认对应（0项）");
    fireEvent.click(screen.getByText("已确认对应（0项）"));
    expect(screen.getByText("尚无已确认映射。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("检索本诊所临床药品"), {
      target: { value: "阿莫西林" },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /选择 阿莫西林胶囊/ }),
    );
    fireEvent.change(screen.getByLabelText("库存商品编码（由目录带入）"), {
      target: { value: "ACI0146-SYNTH-DRUG" },
    });
    expect(screen.queryByLabelText("单位换算版本")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "读取单位依据" }));
    await screen.findByText("依据已读取 · 待人工确认");
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/我确认这是人工核对后的唯一映射/));
    expect(screen.getByRole("button", { name: "确认映射" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "确认映射" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).endsWith("/v1/clinic-admin/drug-erp-mappings") &&
            init?.method === "PUT",
        ),
      ).toBe(true);
    });
    const writeCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/v1/clinic-admin/drug-erp-mappings") &&
        init?.method === "PUT",
    );
    expect(JSON.parse(String(writeCall?.[1]?.body))).toMatchObject({
      catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      erpItemCode: "ACI0146-SYNTH-DRUG",
      baseStockUnit: "片",
      dispensingUnit: "tablet",
      unitConversionVersion: "synthetic-uom-v1",
      humanConfirmedUniqueMapping: true,
    });
    expect(
      JSON.parse(String(writeCall?.[1]?.body)).chineseName,
    ).toBeUndefined();
  });
});
