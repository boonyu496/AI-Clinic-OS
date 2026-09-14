import { describe, expect, it, vi } from "vitest";
import {
  LocalDrugCatalogProvider,
  type DrugCatalogSqlExecutor,
} from "./local-drug-catalog-provider.js";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    name: "阿莫西林胶囊",
    generic_name: "阿莫西林",
    brand_name: null,
    specification: "0.25 g × 24 粒",
    dosage_form: "胶囊剂",
    category: "抗感染药",
    clinical_code: null,
    base_stock_unit: "盒",
    status: "ACTIVE" as const,
    source_system: "LOCAL_MVP" as const,
    created_at: new Date("2026-08-21T00:00:00.000Z"),
    updated_at: new Date("2026-08-21T01:00:00.000Z"),
    strength_amount: null,
    strength_unit: null,
    dispensing_unit: null,
    ...overrides,
  };
}

function database(
  responses: Array<{ rows: unknown[] }>,
): DrugCatalogSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn();
  for (const response of responses) query.mockResolvedValueOnce(response);
  return { query };
}

describe("LocalDrugCatalogProvider", () => {
  it("searches only within the requested tenant and clinic scope", async () => {
    const db = database([{ rows: [row()] }]);
    const provider = new LocalDrugCatalogProvider(db);

    await expect(
      provider.search({
        scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        query: "阿莫西林",
      }),
    ).resolves.toEqual([
      {
        id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
        name: "阿莫西林胶囊",
        genericName: "阿莫西林",
        specification: "0.25 g × 24 粒",
        dosageForm: "胶囊剂",
        category: "抗感染药",
        baseStockUnit: "盒",
        status: "ACTIVE",
        sourceSystem: "LOCAL_MVP",
        createdAt: "2026-08-21T00:00:00.000Z",
        updatedAt: "2026-08-21T01:00:00.000Z",
      },
    ]);

    const sql = db.query.mock.calls[0]?.[0] as string;
    const values = db.query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("LEFT JOIN drug_dose_profile");
    expect(sql).toContain("drug_catalog_item.tenant_id = $1");
    expect(sql).toContain("drug_catalog_item.clinic_id = $2");
    expect(sql).toContain("drug_catalog_item.search_terms ILIKE");
    expect(values).toEqual(["tenant-a", "clinic-a", "阿莫西林"]);
  });

  it("uses the same scope when finding a single catalog item", async () => {
    const db = database([{ rows: [row({ brand_name: "阿莫仙" })] }]);
    const provider = new LocalDrugCatalogProvider(db);

    await expect(
      provider.findById(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      ),
    ).resolves.toMatchObject({
      name: "阿莫西林胶囊",
      brandName: "阿莫仙",
      sourceSystem: "LOCAL_MVP",
    });

    expect(db.query.mock.calls[0]?.[1]).toEqual([
      "tenant-a",
      "clinic-a",
      "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    ]);
    expect(db.query.mock.calls[0]?.[0]).toContain(
      "LEFT JOIN drug_dose_profile",
    );
  });

  it("attaches an explicit dose profile when the catalog row has one", async () => {
    const db = database([
      {
        rows: [
          row({
            strength_amount: "250.000000",
            strength_unit: "mg",
            dispensing_unit: "capsule",
          }),
        ],
      },
    ]);
    const provider = new LocalDrugCatalogProvider(db);

    await expect(
      provider.findById(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      ),
    ).resolves.toMatchObject({
      doseProfile: {
        strengthAmount: "250",
        strengthUnit: "mg",
        dispensingUnit: "capsule",
      },
    });
  });

  it("omits doseProfile when no profile row exists instead of inventing units", async () => {
    const db = database([{ rows: [row()] }]);
    const provider = new LocalDrugCatalogProvider(db);
    const item = await provider.findById(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    );

    expect(item?.doseProfile).toBeUndefined();
  });

  it("returns clinicalCode only when the catalog row has one", async () => {
    const db = database([{ rows: [row({ clinical_code: "AMOX" })] }]);
    const provider = new LocalDrugCatalogProvider(db);
    await expect(
      provider.findById(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      ),
    ).resolves.toMatchObject({ clinicalCode: "AMOX" });
  });

  it("fails closed when a stored dose profile is incomplete", async () => {
    const db = database([
      {
        rows: [
          row({
            strength_amount: "250",
            strength_unit: "mg",
            dispensing_unit: null,
          }),
        ],
      },
    ]);
    const provider = new LocalDrugCatalogProvider(db);

    await expect(
      provider.findById(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      ),
    ).rejects.toThrowError("药品剂量规格不完整");
  });

  it("returns undefined for an item that is absent from the requested scope", async () => {
    const db = database([{ rows: [] }]);
    const provider = new LocalDrugCatalogProvider(db);

    await expect(
      provider.findById(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      ),
    ).resolves.toBeUndefined();
  });
});
