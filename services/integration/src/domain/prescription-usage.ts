import { z } from "zod";
import type { DrugCatalogItem } from "./drug-catalog.js";
import {
  clinicalDispensingUnits,
  clinicalStrengthUnits,
  type ClinicalDispensingUnit,
  type ClinicalStrengthUnit,
} from "./drug-dose.js";
import {
  prescriptionFrequencies,
  prescriptionRoutes,
} from "./prescription-safety.js";

export const prescriptionRouteLabels: Record<
  (typeof prescriptionRoutes)[number],
  string
> = {
  oral: "口服",
  iv: "静脉注射",
  im: "肌肉注射",
  sc: "皮下注射",
  topical: "外用",
  inhale: "吸入",
  rectal: "直肠给药",
};

export const prescriptionFrequencyLabels: Record<
  (typeof prescriptionFrequencies)[number],
  string
> = {
  once: "一次",
  bid: "每日两次",
  tid: "每日三次",
  qid: "每日四次",
  qhs: "每晚一次",
  prn: "必要时",
  q8h: "每8小时一次",
};

export const clinicalStrengthUnitLabels: Record<ClinicalStrengthUnit, string> = {
  mg: "毫克",
  mcg: "微克",
  g: "克",
  mL: "毫升",
  IU: "国际单位",
  unit: "单位",
};

export const clinicalDispensingUnitLabels: Record<
  ClinicalDispensingUnit,
  string
> = {
  tablet: "片",
  capsule: "胶囊",
  drop: "滴",
  puff: "喷",
  mL: "毫升",
  patch: "贴",
  unit: "单位",
};

for (const route of prescriptionRoutes) {
  if (!prescriptionRouteLabels[route]) {
    throw new Error(`missing usage label for route ${route}`);
  }
}

for (const frequency of prescriptionFrequencies) {
  if (!prescriptionFrequencyLabels[frequency]) {
    throw new Error(`missing usage label for frequency ${frequency}`);
  }
}

export const prescriptionCatalogBindErrors = [
  "DRUG_NOT_IN_CLINIC_CATALOG",
  "DRUG_CATALOG_ITEM_NOT_ACTIVE",
  "DRUG_CLINICAL_CODE_NOT_ESTABLISHED",
  "DRUG_CLINICAL_CODE_MISMATCH",
] as const;

export type PrescriptionCatalogBindErrorCode =
  (typeof prescriptionCatalogBindErrors)[number];

export class PrescriptionCatalogBindError extends Error {
  readonly code: PrescriptionCatalogBindErrorCode;

  constructor(code: PrescriptionCatalogBindErrorCode, message: string) {
    super(message);
    this.name = "PrescriptionCatalogBindError";
    this.code = code;
  }
}

export interface PrescriptionUsageFields {
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  doseUnit: ClinicalStrengthUnit;
  route: (typeof prescriptionRoutes)[number];
  frequency: (typeof prescriptionFrequencies)[number];
  dispensingUnit: ClinicalDispensingUnit;
}

export interface StampedPrescriptionUsage {
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  doseUnit: ClinicalStrengthUnit;
  doseUnitLabel: string;
  route: (typeof prescriptionRoutes)[number];
  routeLabel: string;
  frequency: (typeof prescriptionFrequencies)[number];
  frequencyLabel: string;
  dispensingUnit: ClinicalDispensingUnit;
  dispensingUnitLabel: string;
}

const catalogItemIdSchema = z.string().uuid();

export function stampPrescriptionUsage(
  line: PrescriptionUsageFields,
): StampedPrescriptionUsage {
  return {
    catalogItemId: catalogItemIdSchema.parse(line.catalogItemId),
    drugCode: line.drugCode,
    drugDisplayName: line.drugDisplayName,
    doseUnit: line.doseUnit,
    doseUnitLabel: clinicalStrengthUnitLabels[line.doseUnit],
    route: line.route,
    routeLabel: prescriptionRouteLabels[line.route],
    frequency: line.frequency,
    frequencyLabel: prescriptionFrequencyLabels[line.frequency],
    dispensingUnit: line.dispensingUnit,
    dispensingUnitLabel: clinicalDispensingUnitLabels[line.dispensingUnit],
  };
}

export function bindCatalogItemToPrescriptionLine(input: {
  line: PrescriptionUsageFields;
  catalog: DrugCatalogItem | undefined;
}): StampedPrescriptionUsage {
  const catalog = input.catalog;
  if (!catalog || catalog.id !== input.line.catalogItemId) {
    throw new PrescriptionCatalogBindError(
      "DRUG_NOT_IN_CLINIC_CATALOG",
      "所选药品不在本诊所目录内，不能写入处方。",
    );
  }
  if (catalog.status !== "ACTIVE") {
    throw new PrescriptionCatalogBindError(
      "DRUG_CATALOG_ITEM_NOT_ACTIVE",
      "该药品已停用或归档，不能开方。",
    );
  }
  if (!catalog.clinicalCode) {
    throw new PrescriptionCatalogBindError(
      "DRUG_CLINICAL_CODE_NOT_ESTABLISHED",
      "该目录药品尚未建立临床安全编码，不能猜测英文编码。",
    );
  }
  if (catalog.clinicalCode !== input.line.drugCode) {
    throw new PrescriptionCatalogBindError(
      "DRUG_CLINICAL_CODE_MISMATCH",
      "处方药品编码与目录临床安全编码不一致。",
    );
  }
  const displayName = [catalog.name, catalog.specification]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");
  return stampPrescriptionUsage({
    ...input.line,
    catalogItemId: catalog.id,
    drugCode: catalog.clinicalCode,
    drugDisplayName: displayName,
  });
}

export function catalogPrefillFromDoseProfile(catalog: DrugCatalogItem): {
  doseAmount?: string;
  doseUnit?: ClinicalStrengthUnit;
  dispensingUnit?: ClinicalDispensingUnit;
} {
  if (!catalog.doseProfile) {
    return {};
  }
  return {
    doseAmount: catalog.doseProfile.strengthAmount,
    doseUnit: catalog.doseProfile.strengthUnit,
    dispensingUnit: catalog.doseProfile.dispensingUnit,
  };
}
