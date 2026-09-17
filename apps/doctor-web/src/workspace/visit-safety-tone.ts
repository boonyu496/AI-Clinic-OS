import type { VisitSafetyTone } from "./visit-v4-status";

export function visitSafetyPanelClass(tone: VisitSafetyTone): string {
  if (tone === "success")
    return "v4-safety-check-panel v4-safety-check-panel--success";
  if (tone === "danger")
    return "v4-safety-check-panel v4-safety-check-panel--danger";
  return "v4-safety-check-panel v4-safety-check-panel--warning";
}

export function visitSafetyIconClass(tone: VisitSafetyTone): string {
  if (tone === "success")
    return "v4-safety-check-icon v4-safety-check-icon--success";
  if (tone === "danger")
    return "v4-safety-check-icon v4-safety-check-icon--danger";
  return "v4-safety-check-icon v4-safety-check-icon--warning";
}

export function visitSafetyPillClass(tone: VisitSafetyTone): string {
  if (tone === "success") return "v4-safety-pill-pass";
  if (tone === "danger") return "v4-safety-pill-block";
  return "v4-safety-pill-pending";
}

export function dockPulseClass(tone: VisitSafetyTone): string {
  if (tone === "success") return "v4-status-dot-pulse v4-pulse--green";
  if (tone === "danger") return "v4-status-dot-pulse v4-pulse--danger";
  return "v4-status-dot-pulse v4-pulse--warning";
}

export function syncPulseClass(confirmed: boolean): string {
  return confirmed
    ? "v4-status-dot-pulse v4-pulse--green"
    : "v4-status-dot-pulse v4-pulse--warning";
}
