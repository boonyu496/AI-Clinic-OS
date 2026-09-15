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
  value: string,
): { digits: bigint; scale: number } | undefined {
  const match = value.trim().match(/^(\d+)(?:\.(\d{1,4}))?$/);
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
}): { quantity: string; unitLabel: string } | undefined {
  if (!input.doseUnit || input.doseUnit !== input.dispensingUnit) {
    return undefined;
  }
  const times = fixedDailyAdministrations(input.frequency);
  if (times === undefined) return undefined;
  const dose = parsePositiveDecimal(input.doseAmount);
  const days = parsePositiveDecimal(input.durationDays);
  if (!dose || !days) return undefined;
  const quantity = formatDecimal(
    dose.digits * days.digits * BigInt(times),
    dose.scale + days.scale,
  );
  const unitLabel = usageOptionLabel(
    dispensingUnitOptions,
    input.dispensingUnit,
  );
  return { quantity, unitLabel };
}
