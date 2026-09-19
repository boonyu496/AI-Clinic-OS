import type { TcmPrescriptionHerbLine } from "./tcm-prescription-safety.js";

export const TCM_FORMULA_COMPOSITION_UNEXPANDED =
  "TCM_FORMULA_COMPOSITION_UNEXPANDED" as const;
export const TCM_AMOUNT_NOT_ESTABLISHED = "TCM_AMOUNT_NOT_ESTABLISHED" as const;
export const TCM_PROCESSING_NOT_ESTABLISHED =
  "TCM_PROCESSING_NOT_ESTABLISHED" as const;

export type TcmFormulaExpansionFailureCode =
  | typeof TCM_FORMULA_COMPOSITION_UNEXPANDED
  | typeof TCM_AMOUNT_NOT_ESTABLISHED
  | typeof TCM_PROCESSING_NOT_ESTABLISHED;

export interface TcmFormulaCompositionLine {
  herbCode: string;
  herbName: string;
  role?: "JUN" | "CHEN" | "ZUO" | "SHI";
  amountG?: string;
  processing?: string;
}

export interface TcmCandidateExpansionInput {
  kind: "WESTERN_DRUG" | "TCM_HERB" | "TCM_FORMULA";
  candidateId: string;
  code: string;
  displayName: string;
  herbAmountG?: string;
  herbProcessing?: string;
  formulaComposition?: readonly TcmFormulaCompositionLine[];
}

export type TcmCandidateExpansionResult =
  | { ok: true; herbs: TcmPrescriptionHerbLine[] }
  | { ok: false; code: TcmFormulaExpansionFailureCode };

function processingEstablished(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function amountEstablished(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function expandHerbLine(input: {
  lineId: string;
  herbCode: string;
  herbName: string;
  amountG?: string;
  processing?: string;
}): TcmCandidateExpansionResult {
  const amountG = input.amountG?.trim();
  const processing = input.processing?.trim();
  if (!amountEstablished(amountG)) {
    return { ok: false, code: TCM_AMOUNT_NOT_ESTABLISHED };
  }
  if (!processingEstablished(processing)) {
    return { ok: false, code: TCM_PROCESSING_NOT_ESTABLISHED };
  }
  return {
    ok: true,
    herbs: [
      {
        lineId: input.lineId,
        herbCode: input.herbCode,
        herbName: input.herbName,
        amountG,
      },
    ],
  };
}

export function expandTcmCandidateForSafety(
  candidate: TcmCandidateExpansionInput,
): TcmCandidateExpansionResult {
  if (candidate.kind === "TCM_HERB") {
    return expandHerbLine({
      lineId: candidate.candidateId,
      herbCode: candidate.code,
      herbName: candidate.displayName,
      ...(candidate.herbAmountG ? { amountG: candidate.herbAmountG } : {}),
      ...(candidate.herbProcessing
        ? { processing: candidate.herbProcessing }
        : {}),
    });
  }

  if (candidate.kind !== "TCM_FORMULA") {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const composition = candidate.formulaComposition ?? [];
  if (composition.length === 0) {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const herbs: TcmPrescriptionHerbLine[] = [];
  for (const part of composition) {
    const expanded = expandHerbLine({
      lineId: `${candidate.candidateId}:${part.herbCode}`,
      herbCode: part.herbCode,
      herbName: part.herbName,
      ...(part.amountG ? { amountG: part.amountG } : {}),
      ...(part.processing ? { processing: part.processing } : {}),
    });
    if (!expanded.ok) {
      return expanded;
    }
    herbs.push(...expanded.herbs);
  }
  return { ok: true, herbs };
}
