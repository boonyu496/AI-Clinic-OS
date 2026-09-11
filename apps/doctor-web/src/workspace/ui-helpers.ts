import { ClinicApiError, type PatientCandidate } from "../api/clinic-api";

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

export function errorMessage(error: unknown): string {
  if (error instanceof ClinicApiError || error instanceof Error) {
    return error.message;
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
