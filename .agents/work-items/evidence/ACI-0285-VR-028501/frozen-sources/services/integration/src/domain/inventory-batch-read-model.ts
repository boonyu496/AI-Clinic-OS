import { z } from "zod";

const scopedIdentifier = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);
export const inventoryWarehouseCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(140)
  .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,139}$/);
const unitCode = z.string().trim().min(1).max(64);
const decimalString = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,47})(?:\.\d{1,18})?$/);
export const positiveInventoryDecimalStringSchema = decimalString.refine(
  (value) => !/^0(?:\.0+)?$/.test(value),
);
const isoDate = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}, "Invalid calendar date");

export const inventoryUnitRoles = ["PURCHASE", "DISPENSE"] as const;
export type InventoryUnitRole = (typeof inventoryUnitRoles)[number];

export const inventoryBatchQualityStatuses = [
  "AVAILABLE",
  "QUARANTINED",
  "RECALLED",
] as const;
export type InventoryBatchQualityStatus =
  (typeof inventoryBatchQualityStatuses)[number];

export interface InventoryUnitConversion {
  role: InventoryUnitRole;
  sourceUnit: string;
  factorToBase: string;
}

export interface InventoryUnitConversionTable {
  version: string;
  erpItemCode: string;
  baseStockUnit: string;
  effectiveFrom: string;
  expiresAt: string | null;
  mappings: readonly InventoryUnitConversion[];
}

export interface InventoryBatchRecord {
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  locationCode: string | null;
  expiryDate: string;
  qualityStatus: InventoryBatchQualityStatus;
  availableBaseQuantity: string;
  baseStockUnit: string;
}

export interface ErpBatchInventorySnapshot {
  tenantId: string;
  clinicId: string;
  erpItemCode: string;
  sourceSystem: "ERPNEXT_MARLEY";
  sourceVersion: string;
  sourceUpdatedAt: string;
  validUntil: string;
  batches: readonly InventoryBatchRecord[];
  unitConversionTable: InventoryUnitConversionTable;
}

const conversionSchema = z.object({
  role: z.enum(inventoryUnitRoles),
  sourceUnit: unitCode,
  factorToBase: positiveInventoryDecimalStringSchema,
});

export const inventoryUnitConversionTableSchema = z
  .object({
    version: scopedIdentifier,
    erpItemCode: scopedIdentifier,
    baseStockUnit: unitCode,
    effectiveFrom: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    mappings: z.array(conversionSchema).min(1).max(64),
  })
  .superRefine((table, context) => {
    if (
      table.expiresAt &&
      Date.parse(table.expiresAt) <= Date.parse(table.effectiveFrom)
    ) {
      context.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "Conversion table expiry must follow effective time",
      });
    }
  });

const batchSchema = z.object({
  batchId: scopedIdentifier,
  batchNumber: z.string().trim().min(1).max(128),
  warehouseCode: inventoryWarehouseCodeSchema,
  locationCode: scopedIdentifier.nullable(),
  expiryDate: isoDate,
  qualityStatus: z.enum(inventoryBatchQualityStatuses),
  availableBaseQuantity: decimalString,
  baseStockUnit: unitCode,
});

export const erpBatchInventorySnapshotSchema = z
  .object({
    tenantId: scopedIdentifier,
    clinicId: scopedIdentifier,
    erpItemCode: scopedIdentifier,
    sourceSystem: z.literal("ERPNEXT_MARLEY"),
    sourceVersion: scopedIdentifier,
    sourceUpdatedAt: z.string().datetime({ offset: true }),
    validUntil: z.string().datetime({ offset: true }),
    batches: z.array(batchSchema).max(10_000),
    unitConversionTable: inventoryUnitConversionTableSchema,
  })
  .superRefine((snapshot, context) => {
    if (
      Date.parse(snapshot.validUntil) <= Date.parse(snapshot.sourceUpdatedAt)
    ) {
      context.addIssue({
        code: "custom",
        path: ["validUntil"],
        message: "Snapshot validity must follow source update time",
      });
    }
  });

interface ParsedDecimal {
  coefficient: bigint;
  scale: number;
}

function parseDecimal(value: string): ParsedDecimal {
  if (!decimalString.safeParse(value).success) {
    throw new Error("INVALID_DECIMAL");
  }
  const [whole = "0", fraction = ""] = value.split(".");
  return {
    coefficient: BigInt(`${whole}${fraction}`),
    scale: fraction.length,
  };
}

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function alignDecimal(
  left: ParsedDecimal,
  right: ParsedDecimal,
): [bigint, bigint, number] {
  const scale = Math.max(left.scale, right.scale);
  return [
    left.coefficient * powerOfTen(scale - left.scale),
    right.coefficient * powerOfTen(scale - right.scale),
    scale,
  ];
}

function formatDecimal(value: ParsedDecimal): string {
  if (value.coefficient === 0n) return "0";
  let coefficient = value.coefficient;
  let scale = value.scale;
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale -= 1;
  }
  const digits = coefficient.toString().padStart(scale + 1, "0");
  if (scale === 0) return digits;
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export function multiplyDecimalStrings(left: string, right: string): string {
  const a = parseDecimal(left);
  const b = parseDecimal(right);
  return formatDecimal({
    coefficient: a.coefficient * b.coefficient,
    scale: a.scale + b.scale,
  });
}

export function compareDecimalStrings(left: string, right: string): number {
  const [a, b] = alignDecimal(parseDecimal(left), parseDecimal(right));
  return a < b ? -1 : a > b ? 1 : 0;
}

export function addDecimalStrings(left: string, right: string): string {
  const [a, b, scale] = alignDecimal(parseDecimal(left), parseDecimal(right));
  return formatDecimal({ coefficient: a + b, scale });
}

export function subtractDecimalStrings(left: string, right: string): string {
  const [a, b, scale] = alignDecimal(parseDecimal(left), parseDecimal(right));
  if (a < b) throw new Error("NEGATIVE_DECIMAL_RESULT");
  return formatDecimal({ coefficient: a - b, scale });
}

function minimumDecimalString(left: string, right: string): string {
  return compareDecimalStrings(left, right) <= 0 ? left : right;
}

export type UnitConversionOutcome =
  | {
      outcome: "CONVERTED";
      sourceQuantity: string;
      sourceUnit: string;
      baseQuantity: string;
      baseStockUnit: string;
      factorToBase: string;
      tableVersion: string;
    }
  | {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED";
      reason:
        | "TABLE_NOT_EFFECTIVE"
        | "TABLE_EXPIRED"
        | "ITEM_MISMATCH"
        | "MAPPING_MISSING"
        | "MAPPING_CONFLICT";
    };

export function convertInventoryQuantityToBase(input: {
  table: InventoryUnitConversionTable;
  erpItemCode: string;
  role: InventoryUnitRole;
  quantity: string;
  sourceUnit: string;
  evaluatedAt: string;
}): UnitConversionOutcome {
  const quantity = positiveInventoryDecimalStringSchema.parse(input.quantity);
  const table = inventoryUnitConversionTableSchema.parse(input.table);
  const evaluatedAt = z
    .string()
    .datetime({ offset: true })
    .parse(input.evaluatedAt);
  const evaluatedAtMs = Date.parse(evaluatedAt);

  if (table.erpItemCode !== input.erpItemCode) {
    return {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "ITEM_MISMATCH",
    };
  }
  if (Date.parse(table.effectiveFrom) > evaluatedAtMs) {
    return {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "TABLE_NOT_EFFECTIVE",
    };
  }
  if (table.expiresAt && Date.parse(table.expiresAt) <= evaluatedAtMs) {
    return {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "TABLE_EXPIRED",
    };
  }

  const matches = table.mappings.filter(
    (mapping) =>
      mapping.role === input.role && mapping.sourceUnit === input.sourceUnit,
  );
  if (matches.length === 0) {
    return {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "MAPPING_MISSING",
    };
  }
  if (matches.length !== 1) {
    return {
      outcome: "UNIT_CONVERSION_NOT_ESTABLISHED",
      reason: "MAPPING_CONFLICT",
    };
  }

  const mapping = matches[0];
  if (!mapping) throw new Error("MAPPING_NOT_FOUND");
  return {
    outcome: "CONVERTED",
    sourceQuantity: quantity,
    sourceUnit: input.sourceUnit,
    baseQuantity: multiplyDecimalStrings(quantity, mapping.factorToBase),
    baseStockUnit: table.baseStockUnit,
    factorToBase: mapping.factorToBase,
    tableVersion: table.version,
  };
}

export type BatchExclusionReason =
  | "EXPIRED"
  | "QUARANTINED"
  | "RECALLED"
  | "NO_AVAILABLE_QUANTITY"
  | "BASE_UNIT_MISMATCH";

export interface FefoAllocationPreview {
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  locationCode: string | null;
  expiryDate: string;
  allocatedBaseQuantity: string;
  availableBaseQuantity: string;
  baseStockUnit: string;
}

export interface FefoBatchReadModel {
  erpItemCode: string;
  sourceSystem: "ERPNEXT_MARLEY";
  sourceVersion: string;
  sourceUpdatedAt: string;
  validUntil: string;
  evaluatedAt: string;
  asOfDate: string;
  conversion: UnitConversionOutcome;
  allocationStatus:
    | "PREVIEW_COMPLETE"
    | "INSUFFICIENT_ELIGIBLE_STOCK"
    | "UNIT_CONVERSION_NOT_ESTABLISHED";
  allocations: readonly FefoAllocationPreview[];
  excludedBatches: readonly {
    batchId: string;
    reason: BatchExclusionReason;
  }[];
  remainingBaseQuantity: string | null;
  readOnly: true;
}

export function buildFefoBatchReadModel(input: {
  snapshot: ErpBatchInventorySnapshot;
  role: InventoryUnitRole;
  requestedQuantity: string;
  requestedUnit: string;
  evaluatedAt: string;
  asOfDate: string;
}): FefoBatchReadModel {
  const snapshot = erpBatchInventorySnapshotSchema.parse(input.snapshot);
  const evaluatedAt = z
    .string()
    .datetime({ offset: true })
    .parse(input.evaluatedAt);
  const asOfDate = isoDate.parse(input.asOfDate);
  if (
    snapshot.unitConversionTable.erpItemCode !== snapshot.erpItemCode ||
    Date.parse(snapshot.validUntil) <= Date.parse(evaluatedAt)
  ) {
    throw new Error("INVALID_OR_STALE_ERP_INVENTORY_SNAPSHOT");
  }

  const conversion = convertInventoryQuantityToBase({
    table: snapshot.unitConversionTable,
    erpItemCode: snapshot.erpItemCode,
    role: input.role,
    quantity: input.requestedQuantity,
    sourceUnit: input.requestedUnit,
    evaluatedAt,
  });

  const excludedBatches: Array<{
    batchId: string;
    reason: BatchExclusionReason;
  }> = [];
  const eligibleBatches = snapshot.batches.filter((batch) => {
    let reason: BatchExclusionReason | undefined;
    if (batch.qualityStatus === "QUARANTINED") reason = "QUARANTINED";
    else if (batch.qualityStatus === "RECALLED") reason = "RECALLED";
    else if (batch.expiryDate < asOfDate) reason = "EXPIRED";
    else if (/^0(?:\.0+)?$/.test(batch.availableBaseQuantity)) {
      reason = "NO_AVAILABLE_QUANTITY";
    } else if (
      batch.baseStockUnit !== snapshot.unitConversionTable.baseStockUnit
    ) {
      reason = "BASE_UNIT_MISMATCH";
    }
    if (reason) excludedBatches.push({ batchId: batch.batchId, reason });
    return !reason;
  });

  eligibleBatches.sort(
    (left, right) =>
      left.expiryDate.localeCompare(right.expiryDate) ||
      left.warehouseCode.localeCompare(right.warehouseCode) ||
      left.batchNumber.localeCompare(right.batchNumber) ||
      left.batchId.localeCompare(right.batchId),
  );

  if (conversion.outcome !== "CONVERTED") {
    return {
      erpItemCode: snapshot.erpItemCode,
      sourceSystem: snapshot.sourceSystem,
      sourceVersion: snapshot.sourceVersion,
      sourceUpdatedAt: snapshot.sourceUpdatedAt,
      validUntil: snapshot.validUntil,
      evaluatedAt,
      asOfDate,
      conversion,
      allocationStatus: "UNIT_CONVERSION_NOT_ESTABLISHED",
      allocations: [],
      excludedBatches,
      remainingBaseQuantity: null,
      readOnly: true,
    };
  }

  let remaining = conversion.baseQuantity;
  const allocations: FefoAllocationPreview[] = [];
  for (const batch of eligibleBatches) {
    if (compareDecimalStrings(remaining, "0") === 0) break;
    const allocated = minimumDecimalString(
      remaining,
      batch.availableBaseQuantity,
    );
    allocations.push({
      batchId: batch.batchId,
      batchNumber: batch.batchNumber,
      warehouseCode: batch.warehouseCode,
      locationCode: batch.locationCode,
      expiryDate: batch.expiryDate,
      allocatedBaseQuantity: allocated,
      availableBaseQuantity: batch.availableBaseQuantity,
      baseStockUnit: batch.baseStockUnit,
    });
    remaining = subtractDecimalStrings(remaining, allocated);
  }

  return {
    erpItemCode: snapshot.erpItemCode,
    sourceSystem: snapshot.sourceSystem,
    sourceVersion: snapshot.sourceVersion,
    sourceUpdatedAt: snapshot.sourceUpdatedAt,
    validUntil: snapshot.validUntil,
    evaluatedAt,
    asOfDate,
    conversion,
    allocationStatus:
      compareDecimalStrings(remaining, "0") === 0
        ? "PREVIEW_COMPLETE"
        : "INSUFFICIENT_ELIGIBLE_STOCK",
    allocations,
    excludedBatches,
    remainingBaseQuantity: remaining,
    readOnly: true,
  };
}
