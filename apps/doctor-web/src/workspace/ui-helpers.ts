import { ClinicApiError, type PatientCandidate } from "../api/clinic-api";

export type ClinicalReadiness =
  "checking" | "ready" | "unconfigured" | "unavailable";

export type DraftWorkflowState =
  "loading" | "loaded" | "unsaved" | "saved" | "version-conflict" | "error";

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
