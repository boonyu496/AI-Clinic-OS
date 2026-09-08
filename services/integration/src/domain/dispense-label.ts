import { createHash } from "node:crypto";
import type { ClinicProfile } from "./clinic-admin.js";
import type { PatientSafetyProfile } from "./doctor-workspace.js";
import type { DispenseVerificationRecord } from "./dispensing.js";
import type { ErpBatchInventorySnapshot } from "./inventory-batch-read-model.js";
import { compareDecimalStrings } from "./inventory-batch-read-model.js";
import {
  patientAgeDisplay,
  patientSexLabel,
  prescriptionFrequencyLabels,
  prescriptionRouteLabels,
} from "./prescription-print.js";
import type {
  PrescriptionDraft,
  PrescriptionLineInput,
} from "./prescription.js";
import { buildStockLedger, type StockPostingRecord } from "./stock-posting.js";

export const dispenseLabelDocumentKind = "DISPENSE_MEDICATION_LABEL" as const;
export const dispenseLabelFieldListVersion = "d05-dispense-label-v1" as const;

export const dispenseLabelCopy = {
  documentTitle: "发药用药标签",
  printAction: "打印发药标签",
  previewAction: "预览发药标签",
  leafletAction: "查看合规说明书",
  unsignedCannotPrint: "未签署处方不能打印发药标签。",
  aiDraftCannotPrint: "AI 处方候选不能打印发药标签。",
  declinedCannotPrint: "已拒绝签署的处方不能打印发药标签。",
  unverifiedCannotPrint: "尚未完成发药核验，不能打印发药标签。",
  notPostedCannotPrint: "尚未完成库存扣减，不能打印发药标签。",
  nothingDispensed: "没有净发数量，不能打印发药标签。",
  pendingReconciliation: "库存过账结果未知，必须先对账，不能打印发药标签。",
  batchExpired: "所选批次已过期，不能打印发药标签。",
  batchQuarantined: "所选批次处于隔离，不能打印发药标签。",
  batchRecalled: "所选批次已召回，不能打印发药标签。",
  missingRequiredField: "缺少必填标签字段，不能打印。系统不会编造缺失信息。",
  cautionBanner: "仅供处方患者本人使用。用法用量以医嘱为准。",
  electronicDispenseStatement:
    "此标签是已核验并已扣库发药的派生视图，不是签方、核验或库存过账动作。打印失败不会回滚库存。",
  unregisteredSex: "未登记性别",
  unregisteredAge: "未登记年龄",
  adminCannotPrint: "诊所管理员不能打印发药标签。",
  aiCannotPrint: "AI 不能打印发药标签。",
  doctorSelfDispenseLabel: "医生自助发药",
  nurseDispenseLabel: "护士发药",
} as const;

export type DispenseLabelDenyCode =
  | "NOT_SIGNED"
  | "AI_DRAFT_NOT_SIGNED"
  | "DECLINED"
  | "NOT_VERIFIED"
  | "NOT_POSTED"
  | "NOTHING_DISPENSED"
  | "PENDING_RECONCILIATION"
  | "BATCH_EXPIRED"
  | "BATCH_QUARANTINED"
  | "BATCH_RECALLED"
  | "MISSING_REQUIRED_PRINT_FIELD";

export type DispenseLabelGate =
  | { allowed: true; code: "READY_TO_PRINT" }
  | {
      allowed: false;
      code: DispenseLabelDenyCode;
      message: string;
      missingFields?: string[];
    };

export interface DispenseLabelLine {
  lineId: string;
  drugDisplayName: string;
  doseAmount: string;
  doseUnit: string;
  routeLabel: string;
  frequencyLabel: string;
  durationDays: string;
  quantityDispensed: string;
  quantityUnit: string;
  batchNumber: string;
  expiryDate: string;
  usageInstruction: string;
  storageInstruction?: string;
}

export interface DispenseLabelDocument {
  documentKind: typeof dispenseLabelDocumentKind;
  fieldListVersion: typeof dispenseLabelFieldListVersion;
  documentTitle: string;
  clinicDisplayName: string;
  clinicPhone?: string;
  patientDisplayName: string;
  patientSexLabel: string;
  patientAgeDisplay: string;
  encounterId: string;
  dispensedAtDisplay: string;
  dispenserRoleLabel: string;
  cautionBanner: string;
  electronicDispenseStatement: string;
  medicationRequestIds: string[];
  medicationDispenseIds: string[];
  lines: DispenseLabelLine[];
  contentHash: string;
}

export interface AssembleDispenseLabelInput {
  draft: PrescriptionDraft;
  verification?: DispenseVerificationRecord;
  postings?: readonly StockPostingRecord[];
  snapshots: readonly ErpBatchInventorySnapshot[];
  clinic: Pick<ClinicProfile, "displayName" | "phone" | "timezone">;
  patient: Pick<
    PatientSafetyProfile,
    "displayName" | "gender" | "birthDate" | "ageYears"
  >;
  asOfDate: string;
}

function missing(fields: string[]): DispenseLabelGate {
  return {
    allowed: false,
    code: "MISSING_REQUIRED_PRINT_FIELD",
    message: dispenseLabelCopy.missingRequiredField,
    missingFields: fields,
  };
}

function usageInstruction(line: PrescriptionLineInput): string {
  return `${line.doseAmount}${line.doseUnit} ${prescriptionRouteLabels[line.route]} ${prescriptionFrequencyLabels[line.frequency]}，共 ${line.durationDays} 天`;
}

function snapshotFor(
  snapshots: readonly ErpBatchInventorySnapshot[],
  erpItemCode: string,
): ErpBatchInventorySnapshot | undefined {
  return snapshots.find((item) => item.erpItemCode === erpItemCode);
}

function batchQualityGate(
  snapshot: ErpBatchInventorySnapshot | undefined,
  batchId: string,
  asOfDate: string,
): DispenseLabelGate | undefined {
  const batch = snapshot?.batches.find((item) => item.batchId === batchId);
  if (!batch) return undefined;
  if (batch.qualityStatus === "QUARANTINED") {
    return {
      allowed: false,
      code: "BATCH_QUARANTINED",
      message: dispenseLabelCopy.batchQuarantined,
    };
  }
  if (batch.qualityStatus === "RECALLED") {
    return {
      allowed: false,
      code: "BATCH_RECALLED",
      message: dispenseLabelCopy.batchRecalled,
    };
  }
  if (batch.expiryDate < asOfDate) {
    return {
      allowed: false,
      code: "BATCH_EXPIRED",
      message: dispenseLabelCopy.batchExpired,
    };
  }
  return undefined;
}

export function evaluateDispenseLabelGate(
  input: AssembleDispenseLabelInput,
): DispenseLabelGate {
  const { draft } = input;
  if (draft.status === "DRAFT_AI_GENERATED") {
    return {
      allowed: false,
      code: "AI_DRAFT_NOT_SIGNED",
      message: dispenseLabelCopy.aiDraftCannotPrint,
    };
  }
  if (draft.status === "DECLINED") {
    return {
      allowed: false,
      code: "DECLINED",
      message: dispenseLabelCopy.declinedCannotPrint,
    };
  }
  if (draft.status !== "SIGNED") {
    return {
      allowed: false,
      code: "NOT_SIGNED",
      message: dispenseLabelCopy.unsignedCannotPrint,
    };
  }
  if (!input.verification) {
    return {
      allowed: false,
      code: "NOT_VERIFIED",
      message: dispenseLabelCopy.unverifiedCannotPrint,
    };
  }
  const ledger = buildStockLedger(input.verification, input.postings ?? []);
  if (ledger.hasPendingReconciliation) {
    return {
      allowed: false,
      code: "PENDING_RECONCILIATION",
      message: dispenseLabelCopy.pendingReconciliation,
    };
  }
  const printable = ledger.lines.filter(
    (line) => compareDecimalStrings(line.netQuantity, "0") > 0,
  );
  if (printable.length === 0) {
    if (!ledger.stockMutated) {
      return {
        allowed: false,
        code: "NOT_POSTED",
        message: dispenseLabelCopy.notPostedCannotPrint,
      };
    }
    return {
      allowed: false,
      code: "NOTHING_DISPENSED",
      message: dispenseLabelCopy.nothingDispensed,
    };
  }

  for (const confirmed of input.verification.lines) {
    const net = printable.find((line) => line.lineId === confirmed.lineId);
    if (!net) continue;
    const quality = batchQualityGate(
      snapshotFor(input.snapshots, confirmed.erpItemCode),
      confirmed.selectedBatchId,
      input.asOfDate,
    );
    if (quality) return quality;
  }

  const missingFields: string[] = [];
  if (!input.clinic.displayName?.trim()) {
    missingFields.push("clinicDisplayName");
  }
  if (!input.patient.displayName?.trim()) {
    missingFields.push("patientDisplayName");
  }
  if (!draft.encounterId.trim()) missingFields.push("encounterId");
  if (!input.verification.verifiedAt) missingFields.push("dispensedAtDisplay");
  for (const confirmed of input.verification.lines) {
    const net = printable.find((line) => line.lineId === confirmed.lineId);
    if (!net) continue;
    const rxLine = draft.lines.find((line) => line.lineId === confirmed.lineId);
    const snapshot = snapshotFor(input.snapshots, confirmed.erpItemCode);
    const batch = snapshot?.batches.find(
      (item) => item.batchId === confirmed.selectedBatchId,
    );
    if (!rxLine?.drugDisplayName.trim()) {
      missingFields.push(`lines[${confirmed.lineId}].drugDisplayName`);
    }
    if (!rxLine?.doseAmount.trim()) {
      missingFields.push(`lines[${confirmed.lineId}].doseAmount`);
    }
    if (!rxLine?.doseUnit) {
      missingFields.push(`lines[${confirmed.lineId}].doseUnit`);
    }
    if (!rxLine?.route) {
      missingFields.push(`lines[${confirmed.lineId}].routeLabel`);
    }
    if (!rxLine?.frequency) {
      missingFields.push(`lines[${confirmed.lineId}].frequencyLabel`);
    }
    if (!rxLine?.durationDays.trim()) {
      missingFields.push(`lines[${confirmed.lineId}].durationDays`);
    }
    if (!batch?.batchNumber.trim()) {
      missingFields.push(`lines[${confirmed.lineId}].batchNumber`);
    }
    if (!confirmed.selectedExpiryDate) {
      missingFields.push(`lines[${confirmed.lineId}].expiryDate`);
    }
  }
  if (missingFields.length > 0) return missing(missingFields);
  return { allowed: true, code: "READY_TO_PRINT" };
}

export class DispenseLabelDeniedError extends Error {
  readonly code: DispenseLabelDenyCode;
  readonly missingFields?: string[];

  constructor(gate: Extract<DispenseLabelGate, { allowed: false }>) {
    super(gate.message);
    this.name = "DispenseLabelDeniedError";
    this.code = gate.code;
    if (gate.missingFields) this.missingFields = gate.missingFields;
  }
}

function formatDispensedAt(value: string, timeZone?: string): string {
  const issued = new Date(value);
  if (Number.isNaN(issued.getTime())) return `${value} (UTC)`;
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
        .formatToParts(issued)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value]),
    );
    const zone = timeZone || "UTC";
    return `${bag.year}-${bag.month}-${bag.day} ${bag.hour}:${bag.minute} (${zone})`;
  } catch {
    return `${value} (UTC)`;
  }
}

export function assembleDispenseLabel(
  input: AssembleDispenseLabelInput,
): DispenseLabelDocument {
  const gate = evaluateDispenseLabelGate(input);
  if (!gate.allowed) {
    throw new DispenseLabelDeniedError(gate);
  }
  const verification = input.verification as DispenseVerificationRecord;
  const ledger = buildStockLedger(verification, input.postings ?? []);
  const lines: DispenseLabelLine[] = [];
  for (const confirmed of verification.lines) {
    const net = ledger.lines.find(
      (item) =>
        item.lineId === confirmed.lineId &&
        compareDecimalStrings(item.netQuantity, "0") > 0,
    );
    if (!net) continue;
    const rxLine = input.draft.lines.find(
      (item) => item.lineId === confirmed.lineId,
    ) as PrescriptionLineInput;
    const snapshot = snapshotFor(input.snapshots, confirmed.erpItemCode);
    const batch = snapshot?.batches.find(
      (item) => item.batchId === confirmed.selectedBatchId,
    );
    const line: DispenseLabelLine = {
      lineId: confirmed.lineId,
      drugDisplayName: rxLine.drugDisplayName.trim(),
      doseAmount: rxLine.doseAmount,
      doseUnit: rxLine.doseUnit,
      routeLabel: prescriptionRouteLabels[rxLine.route],
      frequencyLabel: prescriptionFrequencyLabels[rxLine.frequency],
      durationDays: rxLine.durationDays,
      quantityDispensed: net.netQuantity,
      quantityUnit: confirmed.requestedUnit,
      batchNumber: batch?.batchNumber.trim() ?? "",
      expiryDate: confirmed.selectedExpiryDate,
      usageInstruction: usageInstruction(rxLine),
    };
    lines.push(line);
  }
  const successfulPostings = (input.postings ?? []).filter(
    (item) =>
      item.fhirMedicationDispenseId &&
      (item.status === "POSTED" || item.status === "PARTIALLY_DISPENSED"),
  );
  const document: DispenseLabelDocument = {
    documentKind: dispenseLabelDocumentKind,
    fieldListVersion: dispenseLabelFieldListVersion,
    documentTitle: dispenseLabelCopy.documentTitle,
    clinicDisplayName: input.clinic.displayName.trim(),
    patientDisplayName: input.patient.displayName.trim(),
    patientSexLabel: patientSexLabel(input.patient.gender),
    patientAgeDisplay: patientAgeDisplay(
      input.patient,
      verification.verifiedAt,
      input.clinic.timezone,
    ),
    encounterId: input.draft.encounterId,
    dispensedAtDisplay: formatDispensedAt(
      verification.verifiedAt,
      input.clinic.timezone,
    ),
    dispenserRoleLabel:
      verification.verificationKind === "NURSE_DISPENSE_VERIFIED"
        ? dispenseLabelCopy.nurseDispenseLabel
        : dispenseLabelCopy.doctorSelfDispenseLabel,
    cautionBanner: dispenseLabelCopy.cautionBanner,
    electronicDispenseStatement: dispenseLabelCopy.electronicDispenseStatement,
    medicationRequestIds: [...(input.draft.medicationRequestIds ?? [])],
    medicationDispenseIds: successfulPostings
      .map((item) => item.fhirMedicationDispenseId)
      .filter((value): value is string => Boolean(value)),
    lines,
    contentHash: createHash("sha256")
      .update(
        JSON.stringify({
          fieldListVersion: dispenseLabelFieldListVersion,
          verificationId: verification.id,
          payloadHash: verification.payloadHash,
          netQuantities: ledger.lines.map((item) => ({
            lineId: item.lineId,
            netQuantity: item.netQuantity,
          })),
        }),
      )
      .digest("hex"),
  };
  if (input.clinic.phone?.trim()) {
    document.clinicPhone = input.clinic.phone.trim();
  }
  return document;
}

export function assembleDispenseLabelOrThrow(
  input: AssembleDispenseLabelInput,
): DispenseLabelDocument {
  return assembleDispenseLabel(input);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderDispenseLabelHtml(
  document: DispenseLabelDocument,
): string {
  const cards = document.lines
    .map(
      (line) => `<article class="label">
<h2>${escapeHtml(document.documentTitle)}</h2>
<p>${escapeHtml(document.clinicDisplayName)}</p>
<p>患者：${escapeHtml(document.patientDisplayName)}　${escapeHtml(document.patientSexLabel)}　${escapeHtml(document.patientAgeDisplay)}</p>
<p>药品：${escapeHtml(line.drugDisplayName)}</p>
<p>用法：${escapeHtml(line.usageInstruction)}</p>
<p>实发：${escapeHtml(`${line.quantityDispensed} ${line.quantityUnit}`)}</p>
<p>批号：${escapeHtml(line.batchNumber)}　效期：${escapeHtml(line.expiryDate)}</p>
<p>发药人：${escapeHtml(document.dispenserRoleLabel)}</p>
<p>发药时间：${escapeHtml(document.dispensedAtDisplay)}</p>
<p class="banner">${escapeHtml(document.cautionBanner)}</p>
</article>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(document.documentTitle)}</title>
<style>
body { font-family: "Source Han Sans SC", "Noto Sans SC", sans-serif; color: #111; margin: 16px; }
.label { border: 2px solid #111; padding: 12px; margin-bottom: 16px; page-break-inside: avoid; }
h2 { font-size: 18px; margin: 0 0 8px; }
.banner { border: 1px solid #111; padding: 6px; font-weight: 600; }
@media print { body { margin: 8mm; } .no-print { display: none; } }
</style>
</head>
<body>
${cards}
<p>${escapeHtml(document.electronicDispenseStatement)}</p>
<p>字段清单：${escapeHtml(document.fieldListVersion)}</p>
</body>
</html>`;
}
