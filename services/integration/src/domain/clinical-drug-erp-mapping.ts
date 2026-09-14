import { z } from "zod";
import {
  clinicalDispensingUnits,
  type ClinicalDispensingUnit,
} from "./drug-dose.js";
import type { DispenseLineConfirmation } from "./dispensing.js";

export const clinicalDrugErpMappingStatuses = ["ACTIVE", "INACTIVE"] as const;

export type ClinicalDrugErpMappingStatus =
  (typeof clinicalDrugErpMappingStatuses)[number];

export const clinicalDrugErpMappingOutcomes = [
  "UNIQUE",
  "NOT_MAPPED",
  "INACTIVE",
  "AMBIGUOUS",
] as const;

export type ClinicalDrugErpMappingOutcome =
  (typeof clinicalDrugErpMappingOutcomes)[number];

export const erpItemCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);

export const confirmClinicalDrugErpMappingSchema = z.strictObject({
  catalogItemId: z.string().uuid(),
  erpItemCode: erpItemCodeSchema,
  specification: z.string().trim().min(1).max(256),
  baseStockUnit: z.string().trim().min(1).max(64),
  dispensingUnit: z.enum(clinicalDispensingUnits),
  unitConversionVersion: z.string().trim().min(1).max(64),
  humanConfirmedUniqueMapping: z.literal(true),
});

export type ConfirmClinicalDrugErpMappingInput = z.infer<
  typeof confirmClinicalDrugErpMappingSchema
>;

export interface ClinicalDrugErpMappingRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  catalogItemId: string;
  erpItemCode: string;
  specification: string;
  baseStockUnit: string;
  dispensingUnit: ClinicalDispensingUnit;
  unitConversionVersion: string;
  status: ClinicalDrugErpMappingStatus;
  mappingVersion: number;
  confirmedBy: string;
  confirmedAt: string;
}

export const clinicalDrugErpMappingUiCopy = {
  unique: "已映射本诊所 ERP 商品。发药将使用该商品编码，不能手填另一套编码。",
  notMapped:
    "当前临床药品尚未建立本诊所 ERP 商品映射，不能做库存发药。仍可保存病历和签署处方。",
  inactive: "该药品映射已停用，不能做库存发药。请由诊所管理员重新确认。",
  ambiguous:
    "本诊所存在多条有效映射，已停止自动选择。请由诊所管理员处理后再发药。",
  mismatch: "填写的 ERP 商品与已确认映射不一致，不能做库存发药。",
  catalogRequired: "处方行缺少本诊所目录药品标识，不能做库存发药。",
  confirmPrompt:
    "我确认这是人工核对后的唯一映射，不是按药名、拼音或相似字符串自动匹配。",
  doctorReadOnly: "医生和护士只能查看映射结果，不能改绑定。",
} as const;

export type ClinicalDrugErpMappingResolution =
  | {
      outcome: "UNIQUE";
      mapping: ClinicalDrugErpMappingRecord;
      message: string;
    }
  | {
      outcome: Exclude<ClinicalDrugErpMappingOutcome, "UNIQUE">;
      mapping?: ClinicalDrugErpMappingRecord;
      message: string;
    };

export function nextMappingVersion(
  previousVersion: number | undefined,
): number {
  return (previousVersion ?? 0) + 1;
}

export function resolveClinicalDrugErpMapping(input: {
  catalogItemId: string;
  rows: readonly ClinicalDrugErpMappingRecord[];
}): ClinicalDrugErpMappingResolution {
  const scoped = input.rows.filter(
    (row) => row.catalogItemId === input.catalogItemId,
  );
  const active = scoped.filter((row) => row.status === "ACTIVE");
  if (active.length === 1) {
    return {
      outcome: "UNIQUE",
      mapping: active[0]!,
      message: clinicalDrugErpMappingUiCopy.unique,
    };
  }
  if (active.length > 1) {
    return {
      outcome: "AMBIGUOUS",
      message: clinicalDrugErpMappingUiCopy.ambiguous,
    };
  }
  if (scoped.length > 0) {
    return {
      outcome: "INACTIVE",
      mapping: scoped[0]!,
      message: clinicalDrugErpMappingUiCopy.inactive,
    };
  }
  return {
    outcome: "NOT_MAPPED",
    message: clinicalDrugErpMappingUiCopy.notMapped,
  };
}

export interface DispenseMappedLine extends DispenseLineConfirmation {
  mappingId: string;
  mappingVersion: number;
  mappingSpecification: string;
  mappingBaseStockUnit: string;
  mappingDispensingUnit: ClinicalDispensingUnit;
  mappingUnitConversionVersion: string;
}

export type DispenseMappingBindResult =
  | { allowed: true; line: DispenseMappedLine }
  | {
      allowed: false;
      code:
        | "DRUG_ERP_MAPPING_NOT_ESTABLISHED"
        | "DRUG_ERP_MAPPING_AMBIGUOUS"
        | "DRUG_ERP_MAPPING_INACTIVE"
        | "DRUG_ERP_MAPPING_MISMATCH"
        | "DRUG_ERP_MAPPING_CATALOG_REQUIRED";
      message: string;
    };

export function bindDispenseLineToMappedErpItem(input: {
  catalogItemId?: string;
  confirmation: DispenseLineConfirmation;
  resolution: ClinicalDrugErpMappingResolution;
}): DispenseMappingBindResult {
  if (!input.catalogItemId) {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_CATALOG_REQUIRED",
      message: clinicalDrugErpMappingUiCopy.catalogRequired,
    };
  }
  if (input.resolution.outcome === "NOT_MAPPED") {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED",
      message: input.resolution.message,
    };
  }
  if (input.resolution.outcome === "AMBIGUOUS") {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_AMBIGUOUS",
      message: input.resolution.message,
    };
  }
  if (input.resolution.outcome === "INACTIVE") {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_INACTIVE",
      message: input.resolution.message,
    };
  }
  if (input.resolution.outcome !== "UNIQUE") {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_NOT_ESTABLISHED",
      message: input.resolution.message,
    };
  }
  const mapping = input.resolution.mapping;
  if (input.confirmation.erpItemCode !== mapping.erpItemCode) {
    return {
      allowed: false,
      code: "DRUG_ERP_MAPPING_MISMATCH",
      message: clinicalDrugErpMappingUiCopy.mismatch,
    };
  }
  return {
    allowed: true,
    line: {
      ...input.confirmation,
      erpItemCode: mapping.erpItemCode,
      mappingId: mapping.id,
      mappingVersion: mapping.mappingVersion,
      mappingSpecification: mapping.specification,
      mappingBaseStockUnit: mapping.baseStockUnit,
      mappingDispensingUnit: mapping.dispensingUnit,
      mappingUnitConversionVersion: mapping.unitConversionVersion,
    },
  };
}

export function publicClinicalDrugErpMapping(
  mapping: ClinicalDrugErpMappingRecord,
) {
  return {
    id: mapping.id,
    catalogItemId: mapping.catalogItemId,
    erpItemCode: mapping.erpItemCode,
    specification: mapping.specification,
    baseStockUnit: mapping.baseStockUnit,
    dispensingUnit: mapping.dispensingUnit,
    unitConversionVersion: mapping.unitConversionVersion,
    status: mapping.status,
    mappingVersion: mapping.mappingVersion,
    confirmedAt: mapping.confirmedAt,
  };
}
