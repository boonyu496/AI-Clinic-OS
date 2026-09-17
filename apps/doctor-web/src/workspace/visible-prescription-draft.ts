import type {
  PrescriptionDraft,
  PrescriptionLineInput,
} from "../api/clinic-api";

export const visibleDraftCopy = {
  empty:
    "当前暂未开立处方草稿。可从右侧显式请求用药候选写入草稿，或在处方步骤手工检索目录。",
  amountUnknown: "金额不在处方草稿中",
  loading: "正在读取处方草稿…",
  loadError: "处方草稿读取失败。未当作已保存。",
  deleteDisabled:
    "当前不能从本表删除。请在处方草稿步骤处理，避免制造第二套处方。",
  copyDisabled: "当前范围内未建立可复制的正式历史处方，复制已禁用。",
  unsynced: "未确认同步",
} as const;

export function draftSyncReceipt(input: {
  loadState: "loading" | "ready" | "error";
  updatedAt?: string;
}): { label: string; confirmed: boolean } {
  if (input.loadState === "loading") {
    return { label: visibleDraftCopy.loading, confirmed: false };
  }
  if (input.loadState === "error" || !input.updatedAt) {
    return { label: visibleDraftCopy.unsynced, confirmed: false };
  }
  return { label: `草稿已同步 ${input.updatedAt}`, confirmed: true };
}

export function visibleDraftLineCount(
  draft: PrescriptionDraft | null | undefined,
): number {
  return draft?.lines.length ?? 0;
}

export function remainingDraftLines(
  lines: PrescriptionLineInput[],
  lineId: string,
): PrescriptionLineInput[] {
  return lines.filter((line) => line.lineId !== lineId);
}
