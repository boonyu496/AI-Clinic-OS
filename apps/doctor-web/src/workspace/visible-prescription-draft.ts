import type { PrescriptionDraft } from "../api/clinic-api";
import { encounterDraftWriteCopy } from "../api/encounter-draft-write-gate";

export type VisibleDraftLoadState =
  "loading" | "ready" | "error" | "unverifiable";

export const visibleDraftCopy = {
  empty:
    "当前暂未开立处方草稿。可从右侧显式请求用药候选写入草稿，或前往处方签署页手工开方。",
  amountUnknown: "金额不在处方草稿中",
  loading: "正在读取处方草稿…",
  loadError: "处方草稿读取失败。未当作已保存。",
  tableReadOnly: encounterDraftWriteCopy.tableReadOnly,
  readOnlyStatus: "只读",
  copyDisabled: "当前范围内未建立可复制的正式历史处方，复制已禁用。",
  unsynced: "未确认同步",
  manualEntryAction: "前往手工开方（处方签署）",
  manualEntryHint:
    "本区不提供未接线的药品搜索。知识或用药候选不可用时，请到处方签署页手工开方。AI 失败不阻断手工路径。待核实的草稿写入会暂时锁住本接诊的草稿写入口。",
} as const;

const MIN_PRESCRIPTION_DRAFT_LINES = 1;

export function canPutDraftLines(
  lines: ReadonlyArray<unknown> | undefined,
): boolean {
  return Array.isArray(lines) && lines.length >= MIN_PRESCRIPTION_DRAFT_LINES;
}

export function draftSyncReceipt(input: {
  loadState: VisibleDraftLoadState;
  updatedAt?: string;
  writeLocked?: boolean;
}): { label: string; confirmed: boolean } {
  if (input.writeLocked || input.loadState === "unverifiable") {
    return { label: encounterDraftWriteCopy.blocked, confirmed: false };
  }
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
