import {
  operationalWorkflowTone,
  type BillingWorkflowDisplayState,
  type DiagnosisWorkflowDisplayState,
  type DispenseWorkflowDisplayState,
  type NoteFormalDisplayState,
  type PrescriptionWorkflowDisplayState,
} from "./ui-helpers";

export type VisitWorkspaceStage =
  "intake" | "note" | "rx" | "billing" | "dispense" | "complete";

export type VisitWorkspaceId = "charting" | "rx" | "settlement" | "complete";

export type VisitCompletionBlockerCode =
  | "PATIENT_CONFIRMATION_REQUIRED"
  | "FORMAL_NOTE_REQUIRED"
  | "CONFIRMED_DIAGNOSIS_REQUIRED"
  | "PRESCRIPTION_DECISION_REQUIRED"
  | "BILLING_RESOLUTION_REQUIRED"
  | "DISPENSE_RESOLUTION_REQUIRED";

export interface VisitCompletionPreviewBlocker {
  code: VisitCompletionBlockerCode;
  message: string;
  actionLabel: string;
  targetStage: VisitWorkspaceStage;
}

export function visitWorkspaceId(stage: VisitWorkspaceStage): VisitWorkspaceId {
  if (stage === "intake" || stage === "note") return "charting";
  if (stage === "rx") return "rx";
  if (stage === "billing" || stage === "dispense") return "settlement";
  return "complete";
}

export function defaultStageForWorkspace(
  workspace: VisitWorkspaceId,
  current: VisitWorkspaceStage,
): VisitWorkspaceStage {
  if (workspace === "charting") return "note";
  if (workspace === "rx") return "rx";
  if (workspace === "settlement") {
    return current === "dispense" ? "dispense" : "billing";
  }
  return "complete";
}

export function settlementStepperTone(
  billing: BillingWorkflowDisplayState,
  dispense: DispenseWorkflowDisplayState,
  prescription: PrescriptionWorkflowDisplayState,
): "neutral" | "success" | "warning" | "danger" {
  const billingTone = operationalWorkflowTone(billing);
  const dispenseTone =
    prescription === "declined" ? "success" : operationalWorkflowTone(dispense);
  if (billingTone === "danger" || dispenseTone === "danger") return "danger";
  if (billingTone === "success" && dispenseTone === "success") return "success";
  if (billingTone === "warning" || dispenseTone === "warning") return "warning";
  return "neutral";
}

function billingResolved(state: BillingWorkflowDisplayState): boolean {
  return state === "payment-due" || state === "paid" || state === "voided";
}

function dispensingResolved(input: {
  prescription: PrescriptionWorkflowDisplayState;
  dispense: DispenseWorkflowDisplayState;
}): boolean {
  if (input.prescription === "declined") return true;
  if (input.prescription !== "signed") return false;
  return (
    input.dispense === "posted" ||
    input.dispense === "returned" ||
    input.dispense === "cancelled"
  );
}

export function previewEncounterCompletionBlockers(input: {
  identityConfirmation: "recorded" | "not-recorded" | string;
  noteFormalState: NoteFormalDisplayState;
  diagnosisState: DiagnosisWorkflowDisplayState;
  prescriptionState: PrescriptionWorkflowDisplayState;
  billingState: BillingWorkflowDisplayState;
  dispenseState: DispenseWorkflowDisplayState;
}): VisitCompletionPreviewBlocker[] {
  const blockers: VisitCompletionPreviewBlocker[] = [];
  if (input.identityConfirmation !== "recorded") {
    blockers.push({
      code: "PATIENT_CONFIRMATION_REQUIRED",
      message: "本接诊缺少患者身份确认记录。",
      actionLabel: "去病历与诊断",
      targetStage: "note",
    });
  }
  if (input.noteFormalState !== "confirmed") {
    blockers.push({
      code: "FORMAL_NOTE_REQUIRED",
      message: "本接诊正式病历尚未由医生确认。",
      actionLabel: "去病历与诊断",
      targetStage: "note",
    });
  }
  if (input.diagnosisState !== "confirmed") {
    blockers.push({
      code: "CONFIRMED_DIAGNOSIS_REQUIRED",
      message: "本接诊缺少已确认的正式诊断。",
      actionLabel: "去确认诊断",
      targetStage: "note",
    });
  }
  if (
    input.prescriptionState !== "signed" &&
    input.prescriptionState !== "declined"
  ) {
    blockers.push({
      code: "PRESCRIPTION_DECISION_REQUIRED",
      message: "本接诊处方尚未完成签署或明确拒绝决策。",
      actionLabel: "去处方",
      targetStage: "rx",
    });
  }
  if (!billingResolved(input.billingState)) {
    blockers.push({
      code: "BILLING_RESOLUTION_REQUIRED",
      message:
        input.prescriptionState === "declined"
          ? "本接诊收费尚未过账、形成欠款或明确作废。拒绝签署处方并不表示本次免收费。"
          : "本接诊收费尚未过账、形成欠款或明确作废。无费用须先按收费契约形成明确结算状态，本页不能跳过。",
      actionLabel: "去收费",
      targetStage: "billing",
    });
  }
  if (
    !dispensingResolved({
      prescription: input.prescriptionState,
      dispense: input.dispenseState,
    })
  ) {
    blockers.push({
      code: "DISPENSE_RESOLUTION_REQUIRED",
      message:
        "已签署处方的发药/库存尚未完成、明确取消/退回，或仍待对账。外配或缺药不能用空白发药页假装完成。",
      actionLabel: "去发药",
      targetStage: "dispense",
    });
  }
  return blockers;
}
