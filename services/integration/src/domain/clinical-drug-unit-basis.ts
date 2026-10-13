import type { ResourceScope } from "./authorization.js";
import { drugCatalogItemSchema, type DrugCatalogItem } from "./drug-catalog.js";
import type { ClinicalDispensingUnit } from "./drug-dose.js";
import {
  compareDecimalStrings,
  convertInventoryQuantityToBase,
  erpBatchInventorySnapshotSchema,
  type ErpBatchInventorySnapshot,
} from "./inventory-batch-read-model.js";
import { clinicalDispensingUnitLabels } from "./prescription-usage.js";

type UnitBasisFailure = { allowed: false; code: string };

export function checkMappedUnitSnapshot(input: {
  scope: ResourceScope;
  erpItemCode: string;
  baseStockUnit: string;
  unitConversionVersion: string;
  snapshot: ErpBatchInventorySnapshot;
  evaluatedAt: string;
}): { allowed: true } | UnitBasisFailure {
  const parsed = erpBatchInventorySnapshotSchema.safeParse(input.snapshot);
  const at = Date.parse(input.evaluatedAt);
  if (!parsed.success || !Number.isFinite(at)) {
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_INVALID" };
  }
  const s = parsed.data;
  if (
    s.tenantId !== input.scope.tenantId ||
    s.clinicId !== input.scope.clinicId ||
    s.erpItemCode !== input.erpItemCode ||
    s.unitConversionTable.erpItemCode !== input.erpItemCode
  ) {
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_SCOPE_MISMATCH" };
  }
  const table = s.unitConversionTable;
  if (
    Date.parse(s.sourceUpdatedAt) > at ||
    Date.parse(s.validUntil) <= at ||
    Date.parse(table.effectiveFrom) > at ||
    (table.expiresAt && Date.parse(table.expiresAt) <= at)
  ) {
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_STALE" };
  }
  if (
    table.baseStockUnit !== input.baseStockUnit ||
    table.version !== input.unitConversionVersion
  ) {
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_MISMATCH" };
  }
  return { allowed: true };
}

export function assessClinicalDrugUnitBasis(input: {
  scope: ResourceScope;
  catalogItem: DrugCatalogItem;
  erpItemCode: string;
  snapshot: ErpBatchInventorySnapshot;
  evaluatedAt: string;
  expectedBaseStockUnit?: string;
  expectedVersion?: string;
  expectedDispensingUnit?: ClinicalDispensingUnit;
}):
  | UnitBasisFailure
  | {
      allowed: true;
      baseStockUnit: string;
      dispensingUnit: ClinicalDispensingUnit;
      unitConversionVersion: string;
      sourceUnit: string;
      factorToBase: string;
    } {
  const snapshot = erpBatchInventorySnapshotSchema.safeParse(input.snapshot);
  if (!snapshot.success)
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_INVALID" };
  const table = snapshot.data.unitConversionTable;
  let catalog;
  try {
    catalog = drugCatalogItemSchema.safeParse(input.catalogItem);
  } catch {
    return {
      allowed: false,
      code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
    };
  }
  if (!catalog.success || catalog.data.status !== "ACTIVE") {
    return {
      allowed: false,
      code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
    };
  }
  const checked = checkMappedUnitSnapshot({
    scope: input.scope,
    erpItemCode: input.erpItemCode,
    snapshot: snapshot.data,
    evaluatedAt: input.evaluatedAt,
    baseStockUnit:
      input.expectedBaseStockUnit ?? input.catalogItem.baseStockUnit,
    unitConversionVersion: input.expectedVersion ?? table.version,
  });
  if (!checked.allowed) return checked;
  if (input.catalogItem.baseStockUnit !== table.baseStockUnit) {
    return { allowed: false, code: "DRUG_ERP_UNIT_BASIS_MISMATCH" };
  }
  const unit = catalog.data.doseProfile?.dispensingUnit;
  if (
    !unit ||
    (input.expectedDispensingUnit && unit !== input.expectedDispensingUnit)
  ) {
    return {
      allowed: false,
      code: "DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED",
    };
  }
  // Only existing clinical unit names/labels are considered. No packaging-derived aliases.
  const candidates = [
    ...new Set([unit, clinicalDispensingUnitLabels[unit]]),
  ].filter((sourceUnit) =>
    table.mappings.some(
      (m) => m.role === "DISPENSE" && m.sourceUnit === sourceUnit,
    ),
  );
  if (candidates.length === 0)
    return { allowed: false, code: "DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED" };
  const conversions = candidates.map((sourceUnit) =>
    convertInventoryQuantityToBase({
      table,
      erpItemCode: input.erpItemCode,
      role: "DISPENSE",
      quantity: "1",
      sourceUnit,
      evaluatedAt: input.evaluatedAt,
    }),
  );
  if (conversions.some((c) => c.outcome !== "CONVERTED")) {
    return { allowed: false, code: "DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED" };
  }
  const first = conversions[0];
  if (
    !first ||
    first.outcome !== "CONVERTED" ||
    conversions.some(
      (c) =>
        c.outcome === "CONVERTED" &&
        compareDecimalStrings(c.factorToBase, first.factorToBase) !== 0,
    )
  ) {
    return { allowed: false, code: "DRUG_ERP_CLINICAL_UNIT_CONFLICT" };
  }
  return {
    allowed: true,
    baseStockUnit: table.baseStockUnit,
    dispensingUnit: unit,
    unitConversionVersion: table.version,
    sourceUnit: first.sourceUnit,
    factorToBase: first.factorToBase,
  };
}
