import {
  type ClinicalHistoryFact,
  type ClinicalHistoryView,
  type EncounterBillingStatus,
  type PatientCandidate,
} from "../api/clinic-api";

export type ClinicalReadiness =
  "checking" | "ready" | "unconfigured" | "unavailable";

export type DraftWorkflowState =
  "loading" | "loaded" | "unsaved" | "saved" | "version-conflict" | "error";

export type NoteFormalDisplayState =
  "none" | "blocked" | "confirmed" | "entered_in_error";

export function noteFormalDisplayLabel(state: NoteFormalDisplayState): string {
  return (
    {
      none: "尚未保存可确认的草稿",
      blocked: "草稿未确认；保存不会成为正式病历",
      confirmed: "已医生确认（本接诊）",
      entered_in_error: "已作废",
    } as const
  )[state];
}

export function noteFormalDisplayTone(
  state: NoteFormalDisplayState,
): "success" | "warning" | "danger" {
  if (state === "confirmed") return "success";
  if (state === "entered_in_error") return "danger";
  return "warning";
}

export type PrescriptionWorkflowDisplayState =
  "none" | "draft" | "signed" | "declined";

export function prescriptionWorkflowLabel(
  state: PrescriptionWorkflowDisplayState,
): string {
  return (
    {
      none: "尚未保存可签署的处方草稿",
      draft: "草稿未签署；保存不会签方",
      signed: "已医生签署（本接诊）",
      declined: "医生已拒绝签署",
    } as const
  )[state];
}

export function prescriptionWorkflowTone(
  state: PrescriptionWorkflowDisplayState,
): "success" | "warning" | "danger" {
  if (state === "signed") return "success";
  if (state === "declined") return "danger";
  return "warning";
}

export type DiagnosisWorkflowDisplayState =
  "loading" | "confirmed" | "not-recorded" | "partial" | "unavailable";

export function confirmedConditionsForEncounter(
  history: ClinicalHistoryView | undefined,
  encounterId: string,
): ClinicalHistoryFact[] {
  if (!history || history.encounterId !== encounterId) return [];
  return history.conditions.items.filter(
    (item) =>
      item.encounterId === encounterId &&
      item.verificationStatus === "confirmed" &&
      item.clinicalStatus === "active",
  );
}

export function diagnosisWorkflowDisplayState(input: {
  encounterId: string;
  history: ClinicalHistoryView | undefined;
  loadState: "loading" | "ready" | "error";
}): DiagnosisWorkflowDisplayState {
  if (input.loadState === "loading") return "loading";
  if (
    input.loadState === "error" ||
    !input.history ||
    input.history.encounterId !== input.encounterId
  ) {
    return "unavailable";
  }
  if (
    confirmedConditionsForEncounter(input.history, input.encounterId).length > 0
  ) {
    return "confirmed";
  }
  if (input.history.conditions.availability === "NOT_AVAILABLE") {
    return "unavailable";
  }
  if (input.history.conditions.availability === "PARTIAL_DATA") {
    return "partial";
  }
  return "not-recorded";
}

export function diagnosisWorkflowLabel(
  state: DiagnosisWorkflowDisplayState,
): string {
  return (
    {
      loading: "正在读取本接诊诊断状态",
      confirmed: "已记录本接诊确认诊断（FHIR Condition）",
      "not-recorded": "本接诊未记录确认诊断；不代表无疾病",
      partial: "诊断资料不完整；未视为本接诊已确认",
      unavailable: "诊断状态暂不可用；未视为已确认",
    } as const
  )[state];
}

export function diagnosisWorkflowTone(
  state: DiagnosisWorkflowDisplayState,
): "neutral" | "success" | "warning" {
  if (state === "confirmed") return "success";
  if (state === "loading") return "neutral";
  return "warning";
}

export type BillingWorkflowDisplayState =
  | "loading"
  | "not-started"
  | "draft"
  | "payment-due"
  | "paid"
  | "voided"
  | "unavailable";

export function billingWorkflowLabel(
  state: BillingWorkflowDisplayState,
): string {
  return (
    {
      loading: "正在读取收费状态",
      "not-started": "尚未建立本接诊收费单",
      draft: "收费单草稿未过账",
      "payment-due": "已过账，仍有待收款",
      paid: "本接诊收费已结清",
      voided: "本接诊收费单均已作废",
      unavailable: "收费状态暂不可用；未视为已收费",
    } as const
  )[state];
}

export function billingDisplayState(
  status: EncounterBillingStatus["status"],
): BillingWorkflowDisplayState {
  return (
    {
      NOT_STARTED: "not-started",
      DRAFT: "draft",
      PAYMENT_DUE: "payment-due",
      PAID: "paid",
      VOIDED: "voided",
    } as const
  )[status];
}

export type DispenseWorkflowDisplayState =
  | "loading"
  | "not-ready"
  | "ready-to-verify"
  | "verified-not-posted"
  | "posted"
  | "partially-dispensed"
  | "returned"
  | "cancelled"
  | "pending-reconciliation"
  | "failed"
  | "unavailable";

export function dispenseWorkflowLabel(
  state: DispenseWorkflowDisplayState,
): string {
  return (
    {
      loading: "正在读取发药状态",
      "not-ready": "待正式签方后进入发药核验",
      "ready-to-verify": "处方已签署，待独立发药核验",
      "verified-not-posted": "发药已核验，尚未扣减 ERP 库存",
      posted: "发药已核验，ERP 库存已扣减",
      "partially-dispensed": "部分发药已扣减，仍有未发数量",
      returned: "已办理退药入库",
      cancelled: "未发剩余已撤销",
      "pending-reconciliation": "库存结果未知，必须人工对账",
      failed: "库存过账失败，未视为已发药",
      unavailable: "发药状态暂不可用；未视为已发药",
    } as const
  )[state];
}

export function operationalWorkflowTone(
  state: BillingWorkflowDisplayState | DispenseWorkflowDisplayState,
): "neutral" | "success" | "warning" | "danger" {
  if (state === "paid" || state === "posted") return "success";
  if (state === "pending-reconciliation" || state === "failed") {
    return "danger";
  }
  if (
    state === "loading" ||
    state === "voided" ||
    state === "returned" ||
    state === "cancelled"
  ) {
    return "neutral";
  }
  return "warning";
}

export function genderLabel(gender: PatientCandidate["gender"]): string {
  return (
    {
      male: "男",
      female: "女",
      other: "其他",
      unknown: "未知",
    } as const
  )[gender ?? "unknown"];
}

function isTransportFailureMessage(message: string): boolean {
  return /failed to execute ['"]json['"]|unexpected end of json|failed to fetch|networkerror|load failed/i.test(
    message,
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return isTransportFailureMessage(error.message)
      ? "来源暂不可用。"
      : error.message;
  }
  return "操作未完成，请稍后重试。";
}

export function clinicRoleLabel(
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN",
): string {
  return (
    {
      DOCTOR: "医生",
      NURSE: "护士",
      CLINIC_ADMIN: "诊所管理员",
    } as const
  )[role];
}

export function formatDateTime(value: string | undefined): string {
  if (!value) return "未记录";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "未记录"
    : new Intl.DateTimeFormat("zh-CN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(parsed);
}

export function getStableKey(
  keys: Map<string, string>,
  operation: string,
  identity: string,
): string {
  const existing = keys.get(identity);
  if (existing) return existing;
  const key = `${operation}-${crypto.randomUUID()}`;
  keys.set(identity, key);
  return key;
}
