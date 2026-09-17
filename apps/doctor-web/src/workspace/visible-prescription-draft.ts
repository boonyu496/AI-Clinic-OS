import {
  ClinicApiError,
  type PrescriptionDraft,
  type PrescriptionLineInput,
} from "../api/clinic-api";

export type VisibleDraftLoadState =
  "loading" | "ready" | "error" | "unverifiable";

export const visibleDraftCopy = {
  empty:
    "当前暂未开立处方草稿。可从右侧显式请求用药候选写入草稿，或前往处方签署页手工开方。",
  amountUnknown: "金额不在处方草稿中",
  loading: "正在读取处方草稿…",
  loadError: "处方草稿读取失败。未当作已保存。",
  deleteDisabled:
    "当前不能从本表删除。请在处方草稿步骤处理，避免制造第二套处方。",
  lastLineDeleteDisabled:
    "当前合同要求处方草稿至少一行，不能删除最后一行。请前往处方签署页处理整方。",
  signedReadOnly: "已签署或已拒绝的处方不能从本表删除。",
  outcomeUnknown:
    "删除结果待核实。未当作已保存。正在只读核对，期间不能发起新的写入。",
  verifying: "正在只读核对删除结果…",
  copyDisabled: "当前范围内未建立可复制的正式历史处方，复制已禁用。",
  unsynced: "未确认同步",
  manualEntryAction: "前往手工开方（处方签署）",
  manualEntryHint:
    "本区不提供未接线的药品搜索。知识或用药候选不可用时，请到处方签署页手工开方。AI 失败不阻断手工路径。",
} as const;

const MIN_PRESCRIPTION_DRAFT_LINES = 1;

export function canPutDraftLines(
  lines: ReadonlyArray<unknown> | undefined,
): boolean {
  return Array.isArray(lines) && lines.length >= MIN_PRESCRIPTION_DRAFT_LINES;
}

export function canDeleteDraftLine(input: {
  status?: PrescriptionDraft["status"];
  lineCount: number;
  writeLocked?: boolean;
}): { allowed: boolean; reason?: string } {
  if (input.writeLocked) {
    return { allowed: false, reason: visibleDraftCopy.outcomeUnknown };
  }
  if (input.status === "SIGNED" || input.status === "DECLINED") {
    return { allowed: false, reason: visibleDraftCopy.signedReadOnly };
  }
  if (input.lineCount <= MIN_PRESCRIPTION_DRAFT_LINES) {
    return { allowed: false, reason: visibleDraftCopy.lastLineDeleteDisabled };
  }
  return { allowed: true };
}

export function draftDeleteOperationKey(
  encounterId: string,
  lineId: string,
  version: number,
): string {
  return `rx-del:${encounterId}:${lineId}:v${version}`;
}

export function isDefinitePrescriptionWriteRejection(error: unknown): boolean {
  if (!(error instanceof ClinicApiError)) return false;
  return (
    error.code === "VALIDATION_ERROR" ||
    error.code === "PRESCRIPTION_VERSION_CONFLICT" ||
    error.code.endsWith("_VERSION_CONFLICT") ||
    error.code === "SAFETY_BLOCKED_NO_OVERRIDE"
  );
}

export function draftSyncReceipt(input: {
  loadState: VisibleDraftLoadState;
  updatedAt?: string;
}): { label: string; confirmed: boolean } {
  if (input.loadState === "loading") {
    return { label: visibleDraftCopy.loading, confirmed: false };
  }
  if (input.loadState === "unverifiable") {
    return { label: visibleDraftCopy.outcomeUnknown, confirmed: false };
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
