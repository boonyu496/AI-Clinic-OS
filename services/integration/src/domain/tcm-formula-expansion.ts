import { parsePositiveDecimalAmount } from "./drug-dose.js";
import {
  parseTcmProcessingCode,
  type TcmProcessingCode,
} from "./tcm-processing.js";
import type { TcmPrescriptionHerbLine } from "./tcm-prescription-safety.js";

export const TCM_FORMULA_COMPOSITION_UNEXPANDED =
  "TCM_FORMULA_COMPOSITION_UNEXPANDED" as const;
export const TCM_AMOUNT_NOT_ESTABLISHED = "TCM_AMOUNT_NOT_ESTABLISHED" as const;
export const TCM_PROCESSING_NOT_ESTABLISHED =
  "TCM_PROCESSING_NOT_ESTABLISHED" as const;
export const TCM_FORMULA_RELEASE_NOT_CURRENT =
  "TCM_FORMULA_RELEASE_NOT_CURRENT" as const;
export const TCM_FORMULA_VERSION_MISMATCH =
  "TCM_FORMULA_VERSION_MISMATCH" as const;
export const TCM_FORMULA_AMBIGUOUS_IDENTITY =
  "TCM_FORMULA_AMBIGUOUS_IDENTITY" as const;

export type TcmFormulaExpansionFailureCode =
  | typeof TCM_FORMULA_COMPOSITION_UNEXPANDED
  | typeof TCM_AMOUNT_NOT_ESTABLISHED
  | typeof TCM_PROCESSING_NOT_ESTABLISHED
  | typeof TCM_FORMULA_RELEASE_NOT_CURRENT
  | typeof TCM_FORMULA_VERSION_MISMATCH
  | typeof TCM_FORMULA_AMBIGUOUS_IDENTITY;

export interface TcmFormulaCompositionLine {
  herbCode: string;
  herbName: string;
  role?: "JUN" | "CHEN" | "ZUO" | "SHI";
  amountG?: string;
  processing?: string;
  processingSourceVersion?: string;
}

export interface TcmCandidateExpansionInput {
  kind: "WESTERN_DRUG" | "TCM_HERB" | "TCM_FORMULA";
  candidateId: string;
  code: string;
  displayName: string;
  herbAmountG?: string;
  herbProcessing?: string;
  herbProcessingSourceVersion?: string;
  formulaComposition?: readonly TcmFormulaCompositionLine[];
}

export type TcmCandidateExpansionResult =
  | { ok: true; herbs: TcmPrescriptionHerbLine[] }
  | { ok: false; code: TcmFormulaExpansionFailureCode };

function expandHerbLine(input: {
  lineId: string;
  herbCode: string;
  herbName: string;
  amountG?: string;
  processing?: string;
  processingSourceVersion?: string;
}): TcmCandidateExpansionResult {
  const amountG = parsePositiveDecimalAmount(input.amountG);
  if (!amountG) {
    return { ok: false, code: TCM_AMOUNT_NOT_ESTABLISHED };
  }
  const processingCode = parseTcmProcessingCode(input.processing);
  const processingSourceVersion = input.processingSourceVersion?.trim();
  if (!processingCode || !processingSourceVersion) {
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
        processingCode,
        processingSourceVersion,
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
      ...(candidate.herbProcessingSourceVersion
        ? {
            processingSourceVersion: candidate.herbProcessingSourceVersion,
          }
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
      ...(part.processingSourceVersion
        ? { processingSourceVersion: part.processingSourceVersion }
        : {}),
    });
    if (!expanded.ok) {
      return expanded;
    }
    herbs.push(...expanded.herbs);
  }
  return { ok: true, herbs };
}

export type { TcmProcessingCode };
