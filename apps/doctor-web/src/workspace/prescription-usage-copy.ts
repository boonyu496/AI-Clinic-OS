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
