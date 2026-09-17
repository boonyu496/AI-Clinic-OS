import type {
  ClinicalHistoryFact,
  ClinicalHistorySection,
  WorkspaceHistoryItem,
} from "../api/clinic-api";

export const visitFactCopy = {
  loading: "正在读取，不能当作已排除。",
  unavailable: "来源不可用，无法核实。",
  noCondition: "未建立已确认慢病记录。这不是无慢病。",
  noAllergy: "未建立已确认过敏记录。这不是无已知过敏。",
  noHistoryRx: "未建立可核实的上次正式处方。",
  copyDisabled: "当前范围内未建立可复制的正式历史处方，复制已禁用。",
  noSafetyPassFromEmpty: "未建立已确认记录。不能解释为未见禁忌或重复用药阻断。",
} as const;

export function factSectionLines(
  loadState: "loading" | "ready" | "error",
  section: ClinicalHistorySection | undefined,
  emptyCopy: string,
): string[] {
  if (loadState === "loading") return [visitFactCopy.loading];
  if (loadState === "error") return [visitFactCopy.unavailable];
  if (!section || section.items.length === 0) return [emptyCopy];
  return section.items.map((item: ClinicalHistoryFact) =>
    item.statusLabel ? `${item.summary} (${item.statusLabel})` : item.summary,
  );
}

export function lastHistoryEncounterLabel(
  _history: WorkspaceHistoryItem[] | undefined,
  signedPrescription?: { signedAt: string } | null,
): { dateLabel: string | null; copyEnabled: false; copyReason: string } {
  return {
    dateLabel: signedPrescription?.signedAt ?? null,
    copyEnabled: false,
    copyReason: visitFactCopy.copyDisabled,
  };
}
