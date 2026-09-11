import { z } from "zod";
import type { EncounterBillingStatus } from "./billing.js";
import type { PrescriptionDraftStatus } from "./prescription.js";
import type { StockLedger } from "./stock-posting.js";

export const encounterCompletionInputSchema = z.object({
  acknowledged: z.literal(true),
});

export type EncounterCompletionInput = z.infer<
  typeof encounterCompletionInputSchema
>;

export type EncounterCompletionBlockerCode =
  | "PATIENT_CONFIRMATION_REQUIRED"
  | "FORMAL_NOTE_REQUIRED"
  | "CONFIRMED_DIAGNOSIS_REQUIRED"
  | "PRESCRIPTION_DECISION_REQUIRED"
  | "BILLING_RESOLUTION_REQUIRED"
  | "DISPENSE_RESOLUTION_REQUIRED";

export interface EncounterCompletionBlocker {
  code: EncounterCompletionBlockerCode;
  message: string;
}

export interface EncounterCompletionReadinessInput {
  identityConfirmed: boolean;
  noteFormalState: "blocked" | "confirmed" | "entered_in_error" | undefined;
  currentEncounterDiagnosisConfirmed: boolean;
  prescriptionStatus: PrescriptionDraftStatus | undefined;
  billingStatus: EncounterBillingStatus["status"];
  dispenseVerificationPresent: boolean;
  stockLedger?: StockLedger;
}

function dispensingResolved(input: EncounterCompletionReadinessInput): boolean {
  if (input.prescriptionStatus === "DECLINED") return true;
  if (input.prescriptionStatus !== "SIGNED") return false;
  if (!input.dispenseVerificationPresent || !input.stockLedger) return false;
  if (input.stockLedger.hasPendingReconciliation) return false;
  return (
    input.stockLedger.aggregateStatus === "POSTED" ||
    input.stockLedger.aggregateStatus === "RETURNED" ||
    input.stockLedger.cancelledRemainder
  );
}

export function evaluateEncounterCompletionReadiness(
  input: EncounterCompletionReadinessInput,
):
  | { allowed: true; blockers: [] }
  | {
      allowed: false;
      blockers: EncounterCompletionBlocker[];
    } {
  const blockers: EncounterCompletionBlocker[] = [];
  if (!input.identityConfirmed) {
    blockers.push({
      code: "PATIENT_CONFIRMATION_REQUIRED",
      message: "本接诊缺少患者身份确认记录。",
    });
  }
  if (input.noteFormalState !== "confirmed") {
    blockers.push({
      code: "FORMAL_NOTE_REQUIRED",
      message: "本接诊正式病历尚未由医生确认。",
    });
  }
  if (!input.currentEncounterDiagnosisConfirmed) {
    blockers.push({
      code: "CONFIRMED_DIAGNOSIS_REQUIRED",
      message: "本接诊缺少 confirmed + active 的正式诊断。",
    });
  }
  if (
    input.prescriptionStatus !== "SIGNED" &&
    input.prescriptionStatus !== "DECLINED"
  ) {
    blockers.push({
      code: "PRESCRIPTION_DECISION_REQUIRED",
      message: "本接诊处方尚未完成签署或明确拒绝决策。",
    });
  }
  if (
    input.billingStatus === "NOT_STARTED" ||
    input.billingStatus === "DRAFT"
  ) {
    blockers.push({
      code: "BILLING_RESOLUTION_REQUIRED",
      message: "本接诊收费尚未过账、形成欠款或明确作废。",
    });
  }
  if (!dispensingResolved(input)) {
    blockers.push({
      code: "DISPENSE_RESOLUTION_REQUIRED",
      message: "已签署处方的发药/库存尚未完成、明确取消/退回，或仍待对账。",
    });
  }
  return blockers.length === 0
    ? { allowed: true, blockers: [] }
    : { allowed: false, blockers };
}
