import type { ClinicAuthoredHerbIdentity } from "./knowledge-clinic-formula.js";
import type { KnowledgeReviewReleaseRecord } from "./knowledge-review.js";
import type { KnowledgeTcmFormulaRecord } from "./knowledge-tcm-ingestion.js";
import {
  TCM_FORMULA_AMBIGUOUS_IDENTITY,
  TCM_FORMULA_COMPOSITION_UNEXPANDED,
  TCM_FORMULA_RELEASE_NOT_CURRENT,
  TCM_FORMULA_VERSION_MISMATCH,
  type TcmFormulaCompositionLine,
  type TcmFormulaExpansionFailureCode,
} from "./tcm-formula-expansion.js";
import { tcmProcessingCatalogVersion } from "./tcm-processing.js";

export interface TcmFormulaCatalogBindInput {
  kind: "WESTERN_DRUG" | "TCM_HERB" | "TCM_FORMULA";
  code: string;
  evidence: ReadonlyArray<{
    identityKind: string;
    code: string;
    releaseId: string;
    version: string;
    contentSha256: string;
  }>;
  release: KnowledgeReviewReleaseRecord | null;
  formulas: readonly KnowledgeTcmFormulaRecord[];
  herbIdentities: readonly ClinicAuthoredHerbIdentity[];
  processingCatalogVersion?: string;
}

export type TcmFormulaCatalogBindResult =
  | { ok: true; formulaComposition: TcmFormulaCompositionLine[] }
  | { ok: false; code: TcmFormulaExpansionFailureCode };

function uniqueReleaseIds(
  evidence: TcmFormulaCatalogBindInput["evidence"],
  formulaCode: string,
): string[] {
  return [
    ...new Set(
      evidence
        .filter(
          (item) =>
            item.identityKind === "formula" && item.code === formulaCode,
        )
        .map((item) => item.releaseId),
    ),
  ];
}

function herbIdentityForPart(
  part: KnowledgeTcmFormulaRecord["composition"][number],
  identities: readonly ClinicAuthoredHerbIdentity[],
): ClinicAuthoredHerbIdentity | null {
  if (part.sourceReleaseId && part.sourceRowId) {
    const matches = identities.filter(
      (identity) =>
        identity.sourceReleaseId === part.sourceReleaseId &&
        identity.sourceRowId === part.sourceRowId,
    );
    return matches.length === 1 ? (matches[0] ?? null) : null;
  }
  const byCode = identities.filter(
    (identity) => identity.code === part.herbCode,
  );
  const unique = byCode.filter(
    (row, index) =>
      byCode.findIndex(
        (candidate) =>
          candidate.sourceReleaseId === row.sourceReleaseId &&
          candidate.sourceRowId === row.sourceRowId,
      ) === index,
  );
  return unique.length === 1 ? (unique[0] ?? null) : null;
}

export function bindPublishedTcmFormulaComposition(
  input: TcmFormulaCatalogBindInput,
): TcmFormulaCatalogBindResult {
  if (input.kind !== "TCM_FORMULA") {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const releaseIds = uniqueReleaseIds(input.evidence, input.code);
  if (releaseIds.length > 1) {
    return { ok: false, code: TCM_FORMULA_AMBIGUOUS_IDENTITY };
  }
  if (releaseIds.length === 0) {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const evidence = input.evidence.find(
    (item) =>
      item.identityKind === "formula" &&
      item.code === input.code &&
      item.releaseId === releaseIds[0],
  );
  if (!evidence) {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const release = input.release;
  if (
    !release ||
    release.id !== evidence.releaseId ||
    release.status !== "ACTIVE" ||
    release.reviewStatus !== "APPROVED"
  ) {
    return { ok: false, code: TCM_FORMULA_RELEASE_NOT_CURRENT };
  }
  if (
    evidence.version !== release.versionLabel ||
    evidence.contentSha256 !== release.contentSha256
  ) {
    return { ok: false, code: TCM_FORMULA_VERSION_MISMATCH };
  }

  const matches = input.formulas.filter(
    (formula) =>
      formula.formulaCode === input.code &&
      formula.releaseId === release.id &&
      formula.reviewStatus === "APPROVED",
  );
  if (matches.length > 1) {
    return { ok: false, code: TCM_FORMULA_AMBIGUOUS_IDENTITY };
  }
  const formula = matches[0];
  if (!formula || formula.composition.length === 0) {
    return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
  }

  const processingCatalogVersion =
    input.processingCatalogVersion ?? tcmProcessingCatalogVersion;
  const composition: TcmFormulaCompositionLine[] = [];
  for (const part of formula.composition) {
    const identity = herbIdentityForPart(part, input.herbIdentities);
    if (!identity || identity.code !== part.herbCode) {
      return { ok: false, code: TCM_FORMULA_COMPOSITION_UNEXPANDED };
    }
    if (
      part.sourceVersionLabel &&
      identity.sourceVersionLabel !== part.sourceVersionLabel
    ) {
      return { ok: false, code: TCM_FORMULA_VERSION_MISMATCH };
    }
    const processing = part.processing?.trim();
    composition.push({
      herbCode: part.herbCode,
      herbName: identity.displayName,
      ...(part.role === "JUN" ||
      part.role === "CHEN" ||
      part.role === "ZUO" ||
      part.role === "SHI"
        ? { role: part.role }
        : {}),
      ...(part.amountG ? { amountG: part.amountG } : {}),
      ...(processing ? { processing } : {}),
      ...(processing
        ? { processingSourceVersion: processingCatalogVersion }
        : {}),
    });
  }
  return { ok: true, formulaComposition: composition };
}
