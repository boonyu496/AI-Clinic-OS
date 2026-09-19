import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrugErpMappingPanel } from "./AppDrugErpMappingPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                },
              ],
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
    expect(await screen.findByText("尚无已确认映射。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认映射" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("检索本诊所临床药品"), {
      target: { value: "阿莫西林" },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /选择 阿莫西林胶囊/ }),
    );
    fireEvent.change(screen.getByLabelText("ERP 商品编码"), {
      target: { value: "ACI0146-SYNTH-DRUG" },
    });
    fireEvent.change(screen.getByLabelText("单位换算版本"), {
      target: { value: "synthetic-uom-v1" },
    });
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
      humanConfirmedUniqueMapping: true,
    });
    expect(
      JSON.parse(String(writeCall?.[1]?.body)).chineseName,
    ).toBeUndefined();
  });
});
