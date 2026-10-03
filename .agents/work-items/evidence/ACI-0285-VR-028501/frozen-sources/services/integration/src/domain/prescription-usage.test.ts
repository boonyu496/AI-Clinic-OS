import { describe, expect, it } from "vitest";
import type { DrugCatalogItem } from "./drug-catalog.js";
import {
  bindCatalogItemToPrescriptionLine,
  catalogPrefillFromDoseProfile,
  PrescriptionCatalogBindError,
  stampPrescriptionUsage,
} from "./prescription-usage.js";

const catalogId = "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101";

function catalog(overrides: Partial<DrugCatalogItem> = {}): DrugCatalogItem {
  return {
    id: catalogId,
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
    clinicalCode: "AMOX",
    ...overrides,
  };
}

const usage = {
  catalogItemId: catalogId,
  drugCode: "AMOX",
  drugDisplayName: "客户端乱填",
  doseUnit: "mg" as const,
  route: "oral" as const,
  frequency: "tid" as const,
  dispensingUnit: "capsule" as const,
};

describe("prescription usage", () => {
  it("stamps Chinese labels from codes and never uses English as the display", () => {
    expect(stampPrescriptionUsage(usage)).toMatchObject({
      routeLabel: "口服",
      frequencyLabel: "每日三次",
      doseUnitLabel: "毫克",
      dispensingUnitLabel: "胶囊",
    });
  });

  it("binds an active catalog item and replaces the client display name", () => {
    const bound = bindCatalogItemToPrescriptionLine({
      line: usage,
      catalog: catalog(),
    });
    expect(bound.drugDisplayName).toBe("阿莫西林胶囊 0.25 g × 24 粒");
    expect(bound.drugCode).toBe("AMOX");
    expect(bound.routeLabel).toBe("口服");
  });

  it("does not invent a clinical code when the catalog item has none", () => {
    expect(() =>
      bindCatalogItemToPrescriptionLine({
        line: usage,
        catalog: catalog({ clinicalCode: undefined }),
      }),
    ).toThrow(PrescriptionCatalogBindError);
    try {
      bindCatalogItemToPrescriptionLine({
        line: usage,
        catalog: catalog({ clinicalCode: undefined }),
      });
    } catch (error) {
      expect(error).toBeInstanceOf(PrescriptionCatalogBindError);
      expect((error as PrescriptionCatalogBindError).code).toBe(
        "DRUG_CLINICAL_CODE_NOT_ESTABLISHED",
      );
    }
  });

  it("rejects inactive or unknown catalog items", () => {
    expect(() =>
      bindCatalogItemToPrescriptionLine({
        line: usage,
        catalog: undefined,
      }),
    ).toThrow(/不在本诊所目录内/);
    expect(() =>
      bindCatalogItemToPrescriptionLine({
        line: usage,
        catalog: catalog({ status: "INACTIVE" }),
      }),
    ).toThrow(/已停用或归档/);
  });

  it("prefills only catalog units from a dose profile and never copies strength into doseAmount", () => {
    expect(catalogPrefillFromDoseProfile(catalog())).toEqual({});
    expect(
      catalogPrefillFromDoseProfile(
        catalog({
          doseProfile: {
            strengthAmount: "250",
            strengthUnit: "mg",
            dispensingUnit: "capsule",
          },
        }),
      ),
    ).toEqual({
      doseUnit: "mg",
      dispensingUnit: "capsule",
    });
  });
});
