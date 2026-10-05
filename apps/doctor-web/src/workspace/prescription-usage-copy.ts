export const prescriptionRouteOptions = [
  { value: "oral", label: "口服" },
  { value: "iv", label: "静脉注射" },
  { value: "im", label: "肌肉注射" },
  { value: "sc", label: "皮下注射" },
  { value: "topical", label: "外用" },
  { value: "inhale", label: "吸入" },
  { value: "rectal", label: "直肠给药" },
] as const;

export const prescriptionFrequencyOptions = [
  { value: "once", label: "一次" },
  { value: "bid", label: "每日两次" },
  { value: "tid", label: "每日三次" },
  { value: "qid", label: "每日四次" },
  { value: "qhs", label: "每晚一次" },
  { value: "prn", label: "必要时" },
  { value: "q8h", label: "每8小时一次" },
] as const;

export const doseUnitOptions = [
  { value: "mg", label: "毫克" },
  { value: "mcg", label: "微克" },
  { value: "g", label: "克" },
  { value: "mL", label: "毫升" },
  { value: "IU", label: "国际单位" },
  { value: "unit", label: "单位" },
] as const;

export const dispensingUnitOptions = [
  { value: "tablet", label: "片" },
  { value: "capsule", label: "胶囊" },
  { value: "drop", label: "滴" },
  { value: "puff", label: "喷" },
  { value: "mL", label: "毫升" },
  { value: "patch", label: "贴" },
  { value: "unit", label: "单位" },
] as const;

export function usageOptionLabel(
  options: readonly { value: string; label: string }[],
  value: string | undefined,
): string {
  return options.find((item) => item.value === value)?.label ?? value ?? "";
}

export function fixedDailyAdministrations(
  frequency: string,
): number | undefined {
  switch (frequency) {
    case "once":
    case "qhs":
      return 1;
    case "bid":
      return 2;
    case "tid":
    case "q8h":
      return 3;
    case "qid":
      return 4;
    default:
      return undefined;
  }
}

function parsePositiveDecimal(
  value?: string,
): { digits: bigint; scale: number } | undefined {
  if (!value || typeof value !== "string") return undefined;
  const match = value.trim().match(/^(\d+)(?:\.(\d{1,6}))?$/);
  if (!match?.[1]) return undefined;
  const fraction = match[2] ?? "";
  const digits = BigInt(`${match[1]}${fraction}`);
  if (digits <= 0n) return undefined;
  return { digits, scale: fraction.length };
}

function formatDecimal(digits: bigint, scale: number): string {
  if (scale === 0) return digits.toString();
  const padded = digits.toString().padStart(scale + 1, "0");
  const whole = padded.slice(0, -scale);
  const fraction = padded.slice(-scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function suggestedDispenseTotal(input: {
  doseAmount: string;
  doseUnit: string;
  frequency: string;
  durationDays: string;
  dispensingUnit: string;
  doseProfile?: {
    strengthAmount: string;
    strengthUnit: string;
    dispensingUnit: string;
  };
}): { quantity: string; unitLabel: string } | undefined {
  const quantity = expectedQuantity(input, input.doseProfile);
  if (!quantity) return undefined;
  const unitLabel = usageOptionLabel(
    dispensingUnitOptions,
    input.dispensingUnit,
  );
  return { quantity, unitLabel };
}

function expectedQuantity(
  line: {
    doseAmount: string;
    doseUnit: string;
    frequency: string;
    durationDays: string;
    dispensingUnit: string;
  },
  profile?: {
    strengthAmount: string;
    strengthUnit: string;
    dispensingUnit: string;
  },
): string | undefined {
  const times = fixedDailyAdministrations(line.frequency);
  const dose = parsePositiveDecimal(line.doseAmount);
  const days = parsePositiveDecimal(line.durationDays);
  if (!times || !dose || !days) return undefined;
  let strength = { digits: 1n, scale: 0 };
  let doseFactor = 1n;
  let strengthFactor = 1n;
  if (line.doseUnit !== line.dispensingUnit) {
    if (!profile || profile.dispensingUnit !== line.dispensingUnit)
      return undefined;
    const parsed = parsePositiveDecimal(profile.strengthAmount);
    if (!parsed) return undefined;
    strength = parsed;
    const factors: Record<string, bigint> = { mcg: 1n, mg: 1000n, g: 1000000n };
    if (line.doseUnit !== profile.strengthUnit) {
      doseFactor = factors[line.doseUnit] ?? 0n;
      strengthFactor = factors[profile.strengthUnit] ?? 0n;
      if (!doseFactor || !strengthFactor) return undefined;
    }
  }
  const numerator =
    dose.digits *
    days.digits *
    BigInt(times) *
    10n ** BigInt(strength.scale) *
    doseFactor;
  const denominator =
    strength.digits * 10n ** BigInt(dose.scale + days.scale) * strengthFactor;
  const scaled = numerator * 1000000n;
  if (scaled % denominator !== 0n) return undefined;
  return formatDecimal(scaled / denominator, 6);
}

export function evaluatePrescriptionQuantityMismatch(
  line: {
    doseAmount?: string;
    doseUnit?: string;
    frequency?: string;
    durationDays?: string;
    dispensingUnit?: string;
    totalQuantity?: string;
    drugDisplayName?: string;
  },
  profile?: {
    strengthAmount: string;
    strengthUnit: string;
    dispensingUnit: string;
  },
): {
  isMismatch: boolean;
  unverifiable?: boolean;
  expectedQuantity?: string;
  message?: string;
} {
  if (
    !line.doseAmount ||
    !line.frequency ||
    !line.durationDays ||
    !line.totalQuantity
  ) {
    return { isMismatch: false };
  }
  if (line.frequency === "prn") {
    return { isMismatch: false };
  }
  const expected = expectedQuantity(
    {
      doseAmount: line.doseAmount,
      doseUnit: line.doseUnit ?? "",
      frequency: line.frequency,
      durationDays: line.durationDays,
      dispensingUnit: line.dispensingUnit ?? "",
    },
    profile,
  );
  if (!expected) return { isMismatch: false, unverifiable: true };
  const actual = parsePositiveDecimal(line.totalQuantity);
  const expectedValue = parsePositiveDecimal(expected);
  if (!actual || !expectedValue) return { isMismatch: false };
  if (
    actual.digits * 10n ** BigInt(expectedValue.scale) !==
    expectedValue.digits * 10n ** BigInt(actual.scale)
  ) {
    return {
      isMismatch: true,
      expectedQuantity: expected,
      message: `用法频次理论用量为 ${expected}，当前设定总量为 ${line.totalQuantity}，存在用量冲突`,
    };
  }
  return { isMismatch: false, expectedQuantity: expected };
}
