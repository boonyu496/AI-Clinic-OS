import { z } from "zod";

export const clinicalStrengthUnits = [
  "mg",
  "mcg",
  "g",
  "mL",
  "IU",
  "unit",
] as const;

export type ClinicalStrengthUnit = (typeof clinicalStrengthUnits)[number];

export const clinicalDispensingUnits = [
  "tablet",
  "capsule",
  "drop",
  "puff",
  "mL",
  "patch",
  "unit",
] as const;

export type ClinicalDispensingUnit = (typeof clinicalDispensingUnits)[number];

const DECIMAL_AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

export function canonicalizeDecimalAmount(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("剂量强度必须为十进制数字字符串，不得使用二进制浮点。");
  }

  const trimmed = value.trim();
  if (!DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
    throw new Error("剂量强度必须为不超过 6 位小数的十进制数字字符串。");
  }

  if (!trimmed.includes(".")) {
    return trimmed;
  }

  const stripped = trimmed.replace(/0+$/, "").replace(/\.$/, "");
  if (stripped === "0" || stripped === "") {
    throw new Error("剂量强度必须大于 0。");
  }

  return stripped;
}

export const decimalAmountSchema = z
  .string()
  .transform(canonicalizeDecimalAmount)
  .refine((value) => Number(value) > 0, "剂量强度必须大于 0。");

export function parsePositiveDecimalAmount(value: unknown): string | null {
  try {
    const parsed = decimalAmountSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const drugDoseProfileSchema = z.object({
  strengthAmount: decimalAmountSchema,
  strengthUnit: z.enum(clinicalStrengthUnits),
  dispensingUnit: z.enum(clinicalDispensingUnits),
});

export type DrugDoseProfile = z.infer<typeof drugDoseProfileSchema>;

export function parseDrugDoseProfile(value: unknown): DrugDoseProfile {
  return drugDoseProfileSchema.parse(value);
}
