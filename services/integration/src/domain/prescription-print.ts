import { createHash } from "node:crypto";
import type { ClinicProfile } from "./clinic-admin.js";
import type { PatientSafetyProfile } from "./doctor-workspace.js";
import type {
  PrescriptionDraft,
  PrescriptionLineInput,
} from "./prescription.js";
import type { SafetyOverallOutcome } from "./prescription-safety.js";

export {
  prescriptionFrequencyLabels,
  prescriptionRouteLabels,
} from "./prescription-usage.js";

export const prescriptionPrintDocumentKind =
  "FORMAL_OUTPATIENT_PRESCRIPTION" as const;
export const prescriptionPrintFieldListVersion = "d05-rx-print-v2" as const;
export const prescriptionPrintModes = ["standard", "large_font"] as const;
export type PrescriptionPrintMode = (typeof prescriptionPrintModes)[number];

export const prescriptionPrintCopy = {
  documentTitle: "门诊正式处方",
  printAction: "打印正式处方",
  printLargeFontAction: "大字版打印",
  previewAction: "预览正式处方",
  unsignedCannotPrint: "未签署处方不能打印成正式处方。",
  aiDraftCannotPrint: "AI 处方候选不能打印成正式处方。",
  declinedCannotPrint: "已拒绝签署的处方不能打印成正式处方。",
  missingRequiredField:
    "缺少必填打印字段，不能打印成正式处方。系统不会编造缺失信息。",
  safetyPassBanner: "已完成安全检查（仅供参考，不替代医师判断）。",
  safetyIncompleteBanner: "安全检查未完成或规则不足。签署不代表安全通过。",
  electronicSignatureStatement:
    "已由具备医师资格的医生电子签署。此打印件不是签方动作，也不能由保存、安全检查、护士或 AI 生成正式处方。",
  unregisteredSex: "未登记性别",
  unregisteredAge: "未登记年龄",
  unregisteredPatientNumber: "未登记病历号",
  unregisteredPrescriberName: "签署医师姓名未在系统登记",
  nurseCannotPrint: "当前角色不能打印正式处方。",
  adminCannotPrint: "诊所管理员不能打印正式处方。",
  aiCannotPrint: "AI 不能打印正式处方。",
  prescriberQualificationLabel: "执业医师",
} as const;

export type PrescriptionPrintDenyCode =
  | "NOT_SIGNED"
  | "AI_DRAFT_NOT_SIGNED"
  | "DECLINED"
  | "MISSING_REQUIRED_PRINT_FIELD"
  | "SAFETY_BLOCKED";

export type PrescriptionPrintGate =
  | { allowed: true; code: "READY_TO_PRINT" }
  | {
      allowed: false;
      code: PrescriptionPrintDenyCode;
      message: string;
      missingFields?: string[];
    };

export interface FormalPrescriptionPrintLine {
  lineId: string;
  drugDisplayName: string;
  doseAmount: string;
  doseUnit: string;
  doseUnitLabel: string;
  routeLabel: string;
  frequencyLabel: string;
  durationDays: string;
  totalQuantity: string;
  dispensingUnitLabel: string;
}

export interface FormalPrescriptionPrintDocument {
  documentKind: typeof prescriptionPrintDocumentKind;
  fieldListVersion: typeof prescriptionPrintFieldListVersion;
  documentTitle: string;
  clinicDisplayName: string;
  clinicAddress?: string;
  clinicPhone?: string;
  patientDisplayName: string;
  patientSexLabel: string;
  patientAgeDisplay: string;
  patientNumber: string;
  encounterId: string;
  issuedAtDisplay: string;
  prescriberDisplayName: string;
  prescriberQualificationLabel: string;
  electronicSignatureStatement: string;
  medicationRequestIds: string[];
  lines: FormalPrescriptionPrintLine[];
  contentHash: string;
  safetyBanner: string;
  safetyOutcome: SafetyOverallOutcome;
}

export interface AssembleFormalPrescriptionPrintInput {
  draft: PrescriptionDraft;
  clinic: Pick<
    ClinicProfile,
    "displayName" | "addressText" | "phone" | "timezone"
  >;
  patient: Pick<
    PatientSafetyProfile,
    "displayName" | "gender" | "birthDate" | "ageYears" | "patientNumber"
  >;
  prescriberDisplayName?: string;
}

function missing(fields: string[]): PrescriptionPrintGate {
  return {
    allowed: false,
    code: "MISSING_REQUIRED_PRINT_FIELD",
    message: prescriptionPrintCopy.missingRequiredField,
    missingFields: fields,
  };
}

export function evaluatePrescriptionPrintGate(
  input: AssembleFormalPrescriptionPrintInput,
): PrescriptionPrintGate {
  const { draft } = input;
  if (draft.status === "DRAFT_AI_GENERATED") {
    return {
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: prescriptionPrintCopy.aiDraftCannotPrint,
    };
  }
  if (draft.status === "DECLINED") {
    return {
      allowed: false,
      code: "DECLINED",
      message: prescriptionPrintCopy.declinedCannotPrint,
    };
  }
  if (draft.status !== "SIGNED") {
    return {
      allowed: false,
      code: "NOT_SIGNED",
      message: prescriptionPrintCopy.unsignedCannotPrint,
    };
  }
  if (draft.boundSafety?.overallOutcome === "BLOCKED") {
    return {
      allowed: false,
      code: "SAFETY_BLOCKED",
      message: prescriptionPrintCopy.unsignedCannotPrint,
    };
  }

  const missingFields: string[] = [];
  if (!input.clinic.displayName?.trim())
    missingFields.push("clinicDisplayName");
  if (!input.patient.displayName?.trim())
    missingFields.push("patientDisplayName");
  if (!draft.encounterId.trim()) missingFields.push("encounterId");
  if (!draft.signedAt) missingFields.push("issuedAtDisplay");
  if (!draft.medicationRequestIds?.length) {
    missingFields.push("medicationRequestIds");
  }
  if (!draft.provenance.contentHash) missingFields.push("contentHash");
  if (draft.lines.length === 0) missingFields.push("lines");
  for (const [index, line] of draft.lines.entries()) {
    if (!line.drugDisplayName.trim()) {
      missingFields.push(`lines[${index}].drugDisplayName`);
    }
    if (!line.doseAmount.trim())
      missingFields.push(`lines[${index}].doseAmount`);
    if (!line.doseUnit) missingFields.push(`lines[${index}].doseUnit`);
    if (!line.doseUnitLabel?.trim()) {
      missingFields.push(`lines[${index}].doseUnitLabel`);
    }
    if (!line.route) missingFields.push(`lines[${index}].routeLabel`);
    if (!line.routeLabel?.trim()) {
      missingFields.push(`lines[${index}].routeLabel`);
    }
    if (!line.frequency) missingFields.push(`lines[${index}].frequencyLabel`);
    if (!line.frequencyLabel?.trim()) {
      missingFields.push(`lines[${index}].frequencyLabel`);
    }
    if (!line.durationDays.trim()) {
      missingFields.push(`lines[${index}].durationDays`);
    }
    if (!line.totalQuantity?.trim()) {
      missingFields.push(`lines[${index}].totalQuantity`);
    }
    if (!line.dispensingUnit) {
      missingFields.push(`lines[${index}].dispensingUnit`);
    }
    if (!line.dispensingUnitLabel?.trim()) {
      missingFields.push(`lines[${index}].dispensingUnitLabel`);
    }
    if (!line.catalogItemId?.trim()) {
      missingFields.push(`lines[${index}].catalogItemId`);
    }
  }
  if (missingFields.length > 0) return missing(missingFields);
  return { allowed: true, code: "READY_TO_PRINT" };
}

export function patientSexLabel(
  gender: PatientSafetyProfile["gender"],
): string {
  if (gender === "male") return "男";
  if (gender === "female") return "女";
  if (gender === "other") return "其他";
  return prescriptionPrintCopy.unregisteredSex;
}

export function patientAgeDisplay(
  patient: Pick<PatientSafetyProfile, "birthDate" | "ageYears">,
  issuedAtIso: string,
  timeZone?: string,
): string {
  if (patient.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(patient.birthDate)) {
    const issued = new Date(issuedAtIso);
    if (!Number.isNaN(issued.getTime())) {
      const years = ageYearsAt(patient.birthDate, issued, timeZone);
      if (years !== undefined) return `${years}岁`;
    }
  }
  if (patient.ageYears !== undefined && Number.isInteger(patient.ageYears)) {
    return `${patient.ageYears}岁`;
  }
  return prescriptionPrintCopy.unregisteredAge;
}

export function ageYearsAt(
  birthDate: string,
  issuedAt: Date,
  timeZone?: string,
): number | undefined {
  const parts = formatDateParts(issuedAt, timeZone);
  if (!parts) return undefined;
  const [year, month, day] = birthDate.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  let age = parts.year - year;
  if (parts.month < month || (parts.month === month && parts.day < day)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return undefined;
  return age;
}

function formatDateParts(
  value: Date,
  timeZone?: string,
): { year: number; month: number; day: number; text: string } | undefined {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const bag = Object.fromEntries(
      formatter
        .formatToParts(value)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value]),
    );
    const year = Number(bag.year);
    const month = Number(bag.month);
    const day = Number(bag.day);
    if (!year || !month || !day) return undefined;
    const zone = timeZone || "UTC";
    return {
      year,
      month,
      day,
      text: `${bag.year}-${bag.month}-${bag.day} ${bag.hour}:${bag.minute} (${zone})`,
    };
  } catch {
    return undefined;
  }
}

function safetyBanner(outcome: SafetyOverallOutcome | undefined): string {
  if (outcome === "PASS") return prescriptionPrintCopy.safetyPassBanner;
  return prescriptionPrintCopy.safetyIncompleteBanner;
}

export function assembleFormalPrescriptionPrint(
  input: AssembleFormalPrescriptionPrintInput,
): FormalPrescriptionPrintDocument {
  const gate = evaluatePrescriptionPrintGate(input);
  if (!gate.allowed) {
    throw Object.assign(new Error(gate.message), {
      printDenyCode: gate.code,
      missingFields: gate.missingFields,
    });
  }
  const { draft } = input;
  const issuedAt = draft.signedAt as string;
  const issued = formatDateParts(new Date(issuedAt), input.clinic.timezone);
  const document: FormalPrescriptionPrintDocument = {
    documentKind: prescriptionPrintDocumentKind,
    fieldListVersion: prescriptionPrintFieldListVersion,
    documentTitle: prescriptionPrintCopy.documentTitle,
    clinicDisplayName: input.clinic.displayName.trim(),
    patientDisplayName: input.patient.displayName.trim(),
    patientSexLabel: patientSexLabel(input.patient.gender),
    patientAgeDisplay: patientAgeDisplay(
      input.patient,
      issuedAt,
      input.clinic.timezone,
    ),
    patientNumber:
      input.patient.patientNumber?.trim() ||
      prescriptionPrintCopy.unregisteredPatientNumber,
    encounterId: draft.encounterId,
    issuedAtDisplay: issued?.text ?? `${issuedAt} (UTC)`,
    prescriberDisplayName:
      input.prescriberDisplayName?.trim() ||
      prescriptionPrintCopy.unregisteredPrescriberName,
    prescriberQualificationLabel:
      prescriptionPrintCopy.prescriberQualificationLabel,
    electronicSignatureStatement:
      prescriptionPrintCopy.electronicSignatureStatement,
    medicationRequestIds: [...(draft.medicationRequestIds ?? [])],
    lines: draft.lines.map(toPrintLine),
    contentHash: draft.provenance.contentHash,
    safetyBanner: safetyBanner(draft.boundSafety?.overallOutcome),
    safetyOutcome: draft.boundSafety?.overallOutcome ?? "ABSTAINED",
  };
  if (input.clinic.addressText?.trim()) {
    document.clinicAddress = input.clinic.addressText.trim();
  }
  if (input.clinic.phone?.trim()) {
    document.clinicPhone = input.clinic.phone.trim();
  }
  return document;
}

function toPrintLine(line: PrescriptionLineInput): FormalPrescriptionPrintLine {
  return {
    lineId: line.lineId,
    drugDisplayName: line.drugDisplayName,
    doseAmount: line.doseAmount,
    doseUnit: line.doseUnit,
    doseUnitLabel: line.doseUnitLabel,
    routeLabel: line.routeLabel,
    frequencyLabel: line.frequencyLabel,
    durationDays: line.durationDays,
    totalQuantity: line.totalQuantity,
    dispensingUnitLabel: line.dispensingUnitLabel,
  };
}

export function printDocumentHash(
  document: FormalPrescriptionPrintDocument,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        fieldListVersion: document.fieldListVersion,
        contentHash: document.contentHash,
        medicationRequestIds: document.medicationRequestIds,
      }),
    )
    .digest("hex");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderFormalPrescriptionPrintHtml(
  document: FormalPrescriptionPrintDocument,
  options?: { mode?: PrescriptionPrintMode },
): string {
  const large = options?.mode === "large_font";
  const lines = document.lines
    .map(
      (line) => `<tr>
<td>${escapeHtml(line.drugDisplayName)}</td>
<td>${escapeHtml(`${line.doseAmount} ${line.doseUnitLabel}`)}</td>
<td>${escapeHtml(line.routeLabel)}</td>
<td>${escapeHtml(line.frequencyLabel)}</td>
<td>${escapeHtml(`${line.durationDays} 天`)}</td>
<td>${escapeHtml(`${line.totalQuantity} ${line.dispensingUnitLabel}`)}</td>
</tr>`,
    )
    .join("");
  const optionalClinic = [
    document.clinicAddress
      ? `<p>地址：${escapeHtml(document.clinicAddress)}</p>`
      : "",
    document.clinicPhone
      ? `<p>电话：${escapeHtml(document.clinicPhone)}</p>`
      : "",
  ].join("");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(document.documentTitle)}${large ? " - 大字无障碍版" : ""}</title>
<style>
body { font-family: "Source Han Sans SC", "Noto Sans SC", sans-serif; color: #111; margin: 24px; font-size: ${large ? "18px" : "14px"}; line-height: 1.6; overflow-wrap: anywhere; }
h1 { font-size: ${large ? "26px" : "22px"}; }
table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: ${large ? "16px" : "14px"}; }
th, td { border: 1px solid #333; padding: ${large ? "10px" : "8px"}; text-align: left; overflow-wrap: anywhere; }
.banner { border: 2px solid #333; padding: 8px; font-weight: 600; }
.meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
@media screen and (max-width: 480px) { .meta { grid-template-columns: 1fr; } }
@media print { body { margin: 12mm; } .no-print { display: none; } }
</style>
</head>
<body>
<h1>${escapeHtml(document.documentTitle)}</h1>
${large ? "<p>大字无障碍版</p>" : ""}
<p>${escapeHtml(document.clinicDisplayName)}</p>
${optionalClinic}
<section class="meta">
<p>患者：${escapeHtml(document.patientDisplayName)}</p>
<p>性别：${escapeHtml(document.patientSexLabel)}</p>
<p>年龄：${escapeHtml(document.patientAgeDisplay)}</p>
<p>病历号：${escapeHtml(document.patientNumber)}</p>
<p>接诊：${escapeHtml(document.encounterId)}</p>
<p>开具时间：${escapeHtml(document.issuedAtDisplay)}</p>
<p>签署医师：${escapeHtml(document.prescriberDisplayName)}</p>
<p>资格：${escapeHtml(document.prescriberQualificationLabel)}</p>
</section>
<p class="banner" role="status">${escapeHtml(document.safetyBanner)}</p>
<table>
<thead><tr><th>药品</th><th>剂量</th><th>途径</th><th>频次</th><th>疗程</th><th>总量</th></tr></thead>
<tbody>${lines}</tbody>
</table>
<p>${escapeHtml(document.electronicSignatureStatement)}</p>
<p>处方标识：${escapeHtml(document.medicationRequestIds.join("、"))}</p>
<p>字段清单：${escapeHtml(document.fieldListVersion)}</p>
</body>
</html>`;
}

export class PrescriptionPrintDeniedError extends Error {
  readonly code: PrescriptionPrintDenyCode;
  readonly missingFields?: string[];

  constructor(gate: Extract<PrescriptionPrintGate, { allowed: false }>) {
    super(gate.message);
    this.name = "PrescriptionPrintDeniedError";
    this.code = gate.code;
    if (gate.missingFields) this.missingFields = gate.missingFields;
  }
}

export function assembleFormalPrescriptionPrintOrThrow(
  input: AssembleFormalPrescriptionPrintInput,
): FormalPrescriptionPrintDocument {
  const gate = evaluatePrescriptionPrintGate(input);
  if (!gate.allowed) {
    throw new PrescriptionPrintDeniedError(gate);
  }
  return assembleFormalPrescriptionPrint(input);
}
