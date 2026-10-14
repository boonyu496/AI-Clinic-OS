import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ClinicApi from "./clinic-api";
let api: typeof ClinicApi;
beforeEach(async () => {
  sessionStorage.clear();
  vi.resetModules();
  api = await import("./clinic-api");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});
const basis = {
  erpItemCode: "SKU / 合成",
  baseStockUnit: "片",
  dispensingUnit: "tablet",
  sourceUnit: "片",
  factorToBase: "0.000000000000000001",
  unitConversionVersion:
    "erp-item-uom-v2-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
  confirmationRequired: true,
};
const input = {
  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  erpItemCode: basis.erpItemCode,
  specification: "5mg × 12片",
  baseStockUnit: "片",
  dispensingUnit: "tablet",
  unitConversionVersion: basis.unitConversionVersion,
  humanConfirmedUniqueMapping: true,
} as const;
const mapping = {
  ...input,
  id: "map-1",
  status: "ACTIVE",
  mappingVersion: 1,
  confirmedAt: "2026-10-13T00:00:00Z",
};
function mock(data: unknown, status = 200) {
  const f = vi.fn(async () => new Response(JSON.stringify(data), { status }));
  vi.stubGlobal("fetch", f);
  return f;
}
describe("unit basis API validation", () => {
  it("persists the marker before network dispatch and clears it only for an exact receipt", async () => {
    const f = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      expect(
        JSON.parse(
          sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1")!,
        ).phase,
      ).toBe("in-flight");
      expect(
        (init?.headers as Record<string, string>)["x-correlation-id"],
      ).toBe(
        JSON.parse(
          sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1")!,
        ).nonce,
      );
      return new Response(JSON.stringify({ data: { mapping } }));
    });
    vi.stubGlobal("fetch", f);
    await api.confirmClinicDrugErpMapping(input);
    expect(
      sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
    ).toBeNull();
  });
  it("sends nothing when marker persistence is unavailable", async () => {
    const f = mock({ data: { mapping } });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("STORAGE_FULL");
    });
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_WRITE_BLOCKED",
    });
    expect(f).not.toHaveBeenCalled();
  });
  it("blocks both mutation APIs after unknown response and module reload while reads stay available", async () => {
    mock({ data: { mapping: { ...mapping, erpItemCode: "OTHER" } } });
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_RESULT_UNKNOWN",
    });
    vi.resetModules();
    api = await import("./clinic-api");
    const f = mock({ data: { mappings: [mapping] } });
    expect(await api.listClinicDrugErpMappings()).toEqual([mapping]);
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_WRITE_BLOCKED",
    });
    await expect(
      api.deactivateClinicDrugErpMapping("map-1"),
    ).rejects.toMatchObject({ code: "DRUG_ERP_MAPPING_WRITE_BLOCKED" });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it.each(["confirm", "deactivate"])(
    "retries %s persistence in the same module without sending until storage recovers",
    async (operation) => {
      const f = mock({
        data: {
          mapping:
            operation === "confirm"
              ? mapping
              : { ...mapping, status: "INACTIVE" },
        },
      });
      const storage = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new Error("STORAGE_FULL");
        });
      const write = () =>
        operation === "confirm"
          ? api.confirmClinicDrugErpMapping(input)
          : api.deactivateClinicDrugErpMapping("map-1");
      for (let i = 0; i < 2; i++) {
        await expect(write()).rejects.toMatchObject({
          code: "DRUG_ERP_MAPPING_WRITE_BLOCKED",
          message:
            "本次未发送对应请求。恢复记录未能保存；请检查浏览器存储后重试。",
        });
        expect(f).not.toHaveBeenCalled();
        expect(
          sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
        ).toBeNull();
      }
      expect(storage).toHaveBeenCalledTimes(2);
      storage.mockRestore();
      await write();
      expect(f).toHaveBeenCalledTimes(1);
    },
  );
  it("keeps a pending write locked after reload before its promise settles", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((r) => {
            resolve = r;
          }),
      ),
    );
    const pending = api.confirmClinicDrugErpMapping(input);
    vi.resetModules();
    const reloaded = await import("./clinic-api");
    await expect(
      reloaded.deactivateClinicDrugErpMapping("map-1"),
    ).rejects.toMatchObject({ code: "DRUG_ERP_MAPPING_WRITE_BLOCKED" });
    resolve(new Response(JSON.stringify({ data: { mapping } })));
    await pending;
  });
  it("clears a definite pre-write version rejection so fresh explicit confirmation remains possible", async () => {
    mock(
      {
        error: { code: "DRUG_ERP_UNIT_BASIS_MISMATCH", message: "单位已变化" },
      },
      409,
    );
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_UNIT_BASIS_MISMATCH",
    });
    expect(
      sessionStorage.getItem("clinic.drug-erp-mapping-write-gate.v1"),
    ).toBeNull();
    mock({ data: { mapping } });
    expect(await api.confirmClinicDrugErpMapping(input)).toEqual(mapping);
  });
  it("preserves deactivation uncertainty after transport failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(api.deactivateClinicDrugErpMapping("map-1")).rejects.toThrow();
    vi.resetModules();
    api = await import("./clinic-api");
    const f = mock({ data: { mapping } });
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_WRITE_BLOCKED",
    });
    expect(f).not.toHaveBeenCalled();
  });
  it("reads encoded scoped query, preserves decimal precision and never writes", async () => {
    const f = mock({ data: basis });
    expect(
      await api.getClinicDrugErpUnitBasis(
        input.catalogItemId,
        basis.erpItemCode,
      ),
    ).toEqual(basis);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const query = new URL(url, "https://synthetic.invalid").searchParams;
    expect(query.get("catalogItemId")).toBe(input.catalogItemId);
    expect(query.get("erpItemCode")).toBe(basis.erpItemCode);
    expect(init.method).toBeUndefined();
    expect(init.credentials).toBe("same-origin");
  });
  it.each([
    { erpItemCode: "OTHER" },
    { baseStockUnit: "" },
    { baseStockUnit: "x".repeat(65) },
    { sourceUnit: null },
    { sourceUnit: "\u0000片" },
    { dispensingUnit: "box" },
    { unitConversionVersion: "" },
    { unitConversionVersion: "x".repeat(65) },
    { factorToBase: "0" },
    { factorToBase: "0.000" },
    { factorToBase: "-1" },
    { factorToBase: "1e3" },
    { factorToBase: 1 },
    { factorToBase: "NaN" },
    { factorToBase: "0.0000000000000000001" },
    { confirmationRequired: false },
    { confirmationRequired: "true" },
  ])("rejects invalid basis %j", async (invalid) => {
    mock({ data: { ...basis, ...invalid } });
    await expect(
      api.getClinicDrugErpUnitBasis(input.catalogItemId, basis.erpItemCode),
    ).rejects.toMatchObject({ code: "DRUG_ERP_UNIT_BASIS_INVALID" });
  });
  it.each([null, {}, { data: null }, { data: [] }])(
    "rejects missing envelope %j",
    async (value) => {
      mock(value);
      await expect(
        api.getClinicDrugErpUnitBasis(input.catalogItemId, basis.erpItemCode),
      ).rejects.toMatchObject({ code: "DRUG_ERP_UNIT_BASIS_INVALID" });
    },
  );
  it("preserves permission denial rather than treating it as empty basis", async () => {
    mock({ error: { code: "FORBIDDEN", message: "无权限" } }, 403);
    await expect(
      api.getClinicDrugErpUnitBasis(input.catalogItemId, basis.erpItemCode),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
  it("accepts only an exact active mapping receipt", async () => {
    mock({ data: { mapping } });
    expect(await api.confirmClinicDrugErpMapping(input)).toEqual(mapping);
  });
  it.each([
    { erpItemCode: "OTHER" },
    { catalogItemId: "OTHER" },
    { specification: "different" },
    { baseStockUnit: "盒" },
    { dispensingUnit: "capsule" },
    { unitConversionVersion: "old" },
    { status: "INACTIVE" },
    { mappingVersion: 0 },
    { confirmedAt: "" },
  ])("does not claim saved on a mismatched receipt %j", async (invalid) => {
    mock({ data: { mapping: { ...mapping, ...invalid } } });
    await expect(api.confirmClinicDrugErpMapping(input)).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_RESULT_UNKNOWN",
    });
  });
  it.each([
    null,
    {},
    { data: { mappings: null } },
    { data: { mappings: [{}] } },
  ])("rejects invalid list %j", async (value) => {
    mock(value);
    await expect(api.listClinicDrugErpMappings()).rejects.toMatchObject({
      code: "DRUG_ERP_MAPPING_UNAVAILABLE",
    });
  });
  it("accepts list and exact deactivation but rejects false success", async () => {
    mock({ data: { mappings: [mapping] } });
    expect(await api.listClinicDrugErpMappings()).toEqual([mapping]);
    mock({ data: { mapping: { ...mapping, status: "INACTIVE" } } });
    expect((await api.deactivateClinicDrugErpMapping("map-1")).status).toBe(
      "INACTIVE",
    );
    mock({ data: { mapping } });
    await expect(
      api.deactivateClinicDrugErpMapping("map-1"),
    ).rejects.toMatchObject({ code: "DRUG_ERP_MAPPING_RESULT_UNKNOWN" });
  });
});
