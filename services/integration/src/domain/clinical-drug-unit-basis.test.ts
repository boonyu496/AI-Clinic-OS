import { describe, expect, it } from "vitest";
import {
  assessClinicalDrugUnitBasis,
  checkMappedUnitSnapshot,
} from "./clinical-drug-unit-basis.js";
import type { DrugCatalogItem } from "./drug-catalog.js";
import type { ErpBatchInventorySnapshot } from "./inventory-batch-read-model.js";

const item: DrugCatalogItem = {
  id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
  name: "Synthetic",
  baseStockUnit: "片",
  status: "ACTIVE",
  sourceSystem: "LOCAL_MVP",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  doseProfile: {
    strengthAmount: "1",
    strengthUnit: "mg",
    dispensingUnit: "tablet",
  },
};
function snapshot(): ErpBatchInventorySnapshot {
  return {
    tenantId: "t-a",
    clinicId: "c-a",
    erpItemCode: "ITEM-A",
    sourceSystem: "ERPNEXT_MARLEY",
    sourceVersion: "synthetic",
    sourceUpdatedAt: "2026-10-13T00:00:00Z",
    validUntil: "2026-10-13T00:05:00Z",
    batches: [],
    unitConversionTable: {
      version: "content-version-a",
      erpItemCode: "ITEM-A",
      baseStockUnit: "片",
      effectiveFrom: "2026-01-01T00:00:00Z",
      expiresAt: null,
      mappings: [{ role: "DISPENSE", sourceUnit: "片", factorToBase: "1" }],
    },
  };
}
function assess(s = snapshot(), catalogItem = item) {
  return assessClinicalDrugUnitBasis({
    scope: { tenantId: "t-a", clinicId: "c-a" },
    catalogItem,
    erpItemCode: "ITEM-A",
    snapshot: s,
    evaluatedAt: "2026-10-13T00:01:00Z",
  });
}
describe("trusted clinical drug unit basis", () => {
  it("fails closed on malformed profile data without propagating transform errors", () => {
    expect(
      assess(snapshot(), {
        ...item,
        doseProfile: {
          strengthAmount: "invalid",
          strengthUnit: "mg",
          dispensingUnit: "tablet",
        },
      }),
    ).toMatchObject({
      allowed: false,
      code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
    });
  });
  it("returns existing ERP evidence without creating an approval", () => {
    expect(assess()).toEqual({
      allowed: true,
      baseStockUnit: "片",
      dispensingUnit: "tablet",
      sourceUnit: "片",
      factorToBase: "1",
      unitConversionVersion: "content-version-a",
    });
  });
  it("does not infer a clinical unit from a packaging unit", () => {
    const s = snapshot();
    s.unitConversionTable.mappings = [
      { role: "DISPENSE", sourceUnit: "盒", factorToBase: "1" },
    ];
    expect(assess(s)).toMatchObject({
      allowed: false,
      code: "DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED",
    });
  });
  it("requires a clinical profile instead of assigning unit to every package", () => {
    const noProfile = { ...item };
    delete noProfile.doseProfile;
    expect(assess(snapshot(), noProfile)).toMatchObject({
      allowed: false,
      code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
    });
  });
  it("rejects disagreement between label and enum unit conversion", () => {
    const s = snapshot();
    s.unitConversionTable.mappings = [
      ...s.unitConversionTable.mappings,
      { role: "DISPENSE", sourceUnit: "tablet", factorToBase: "2" },
    ];
    expect(assess(s)).toMatchObject({
      allowed: false,
      code: "DRUG_ERP_CLINICAL_UNIT_CONFLICT",
    });
  });
  it("accepts equal exact label and enum factors", () => {
    const s = snapshot();
    s.unitConversionTable.mappings = [
      ...s.unitConversionTable.mappings,
      { role: "DISPENSE", sourceUnit: "tablet", factorToBase: "1.00" },
    ];
    expect(assess(s)).toMatchObject({ allowed: true });
  });
  it("rejects duplicate mappings, even if their factors happen to agree", () => {
    const s = snapshot();
    s.unitConversionTable.mappings = [
      ...s.unitConversionTable.mappings,
      ...s.unitConversionTable.mappings,
    ];
    expect(assess(s)).toMatchObject({ allowed: false });
  });
  it.each(["tenantId", "clinicId", "erpItemCode"] as const)(
    "rejects wrong snapshot %s",
    (key) => {
      const s = snapshot();
      s[key] = "other";
      expect(assess(s)).toMatchObject({
        allowed: false,
        code: "DRUG_ERP_UNIT_BASIS_SCOPE_MISMATCH",
      });
    },
  );
  it("rejects a future read and an expired read", () => {
    for (const overrides of [
      { sourceUpdatedAt: "2026-10-13T00:02:00Z" },
      { validUntil: "2026-10-13T00:01:00Z" },
    ]) {
      expect(assess({ ...snapshot(), ...overrides })).toMatchObject({
        allowed: false,
        code: "DRUG_ERP_UNIT_BASIS_STALE",
      });
    }
  });
  it("rejects out-of-effective-time tables", () => {
    for (const overrides of [
      { effectiveFrom: "2026-10-13T00:02:00Z" },
      { expiresAt: "2026-10-13T00:01:00Z" },
    ]) {
      const s = snapshot();
      Object.assign(s.unitConversionTable, overrides);
      expect(assess(s)).toMatchObject({
        allowed: false,
        code: "DRUG_ERP_UNIT_BASIS_STALE",
      });
    }
  });
  it("rejects a changed stock unit or mapped conversion version", () => {
    for (const overrides of [
      { baseStockUnit: "盒" },
      { unitConversionVersion: "old-content" },
    ]) {
      expect(
        checkMappedUnitSnapshot({
          scope: { tenantId: "t-a", clinicId: "c-a" },
          erpItemCode: "ITEM-A",
          baseStockUnit: "片",
          unitConversionVersion: "content-version-a",
          snapshot: snapshot(),
          evaluatedAt: "2026-10-13T00:01:00Z",
          ...overrides,
        }),
      ).toMatchObject({ allowed: false, code: "DRUG_ERP_UNIT_BASIS_MISMATCH" });
    }
  });
});
