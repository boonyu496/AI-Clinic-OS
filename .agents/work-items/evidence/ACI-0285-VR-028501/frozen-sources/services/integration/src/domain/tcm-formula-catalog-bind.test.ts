import { describe, expect, it } from "vitest";
import type { ClinicAuthoredHerbIdentity } from "./knowledge-clinic-formula.js";
import type { KnowledgeReviewReleaseRecord } from "./knowledge-review.js";
import type { KnowledgeTcmFormulaRecord } from "./knowledge-tcm-ingestion.js";
import { bindPublishedTcmFormulaComposition } from "./tcm-formula-catalog-bind.js";
import {
  TCM_FORMULA_AMBIGUOUS_IDENTITY,
  TCM_FORMULA_COMPOSITION_UNEXPANDED,
  TCM_FORMULA_RELEASE_NOT_CURRENT,
  TCM_FORMULA_VERSION_MISMATCH,
} from "./tcm-formula-expansion.js";
import { tcmProcessingCatalogVersion } from "./tcm-processing.js";

const RELEASE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const HERB_RELEASE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GANCAO_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GANSU_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function release(
  overrides: Partial<KnowledgeReviewReleaseRecord> = {},
): KnowledgeReviewReleaseRecord {
  return {
    id: RELEASE_ID,
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    datasetId: "clinic.formula.CLINIC-INCOMPAT",
    sourceKind: "INTERNAL",
    title: "上呼吸道感染甘草甘遂方",
    publisher: "本诊所",
    versionLabel: "clinic-authored-v1",
    licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
    contentSha256: "c".repeat(64),
    rowCount: 1,
    status: "ACTIVE",
    reviewStatus: "APPROVED",
    importedBy: "doctor-1",
    importedAt: "2026-09-19T00:00:00.000Z",
    reviewedBy: "doctor-1",
    reviewedAt: "2026-09-19T00:00:00.000Z",
    isPatientRecord: false,
    ...overrides,
  };
}

function identity(
  overrides: Partial<ClinicAuthoredHerbIdentity> &
    Pick<ClinicAuthoredHerbIdentity, "code" | "displayName" | "sourceRowId">,
): ClinicAuthoredHerbIdentity {
  return {
    sourceReleaseId: HERB_RELEASE_ID,
    sourceVersionLabel: "wp22-v1",
    ...overrides,
  };
}

function formula(
  overrides: Partial<KnowledgeTcmFormulaRecord> = {},
): KnowledgeTcmFormulaRecord {
  return {
    id: "formula-1",
    releaseId: RELEASE_ID,
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    formulaCode: "CLINIC-INCOMPAT",
    formulaName: "上呼吸道感染甘草甘遂方",
    formulaPinyin: null,
    aliases: ["CLINIC-INCOMPAT"],
    sourceType: "CLINIC",
    sourceBook: null,
    sourceChapter: null,
    composition: [
      {
        herbCode: "gancao",
        role: "JUN",
        sourceReleaseId: HERB_RELEASE_ID,
        sourceRowId: GANCAO_ID,
        sourceVersionLabel: "wp22-v1",
        amountG: "6",
        processing: "RAW",
      },
      {
        herbCode: "gansui",
        role: "ZUO",
        sourceReleaseId: HERB_RELEASE_ID,
        sourceRowId: GANSU_ID,
        sourceVersionLabel: "wp22-v1",
        amountG: "1.5",
        processing: "PREPARED",
      },
    ],
    functions: null,
    indications: null,
    tcmPattern: null,
    copyrightStatus: "FIRST_PARTY_CLINIC_AUTHORED",
    reviewStatus: "APPROVED",
    ...overrides,
  };
}

const herbs = [
  identity({
    code: "gancao",
    displayName: "甘草",
    sourceRowId: GANCAO_ID,
  }),
  identity({
    code: "gansui",
    displayName: "甘遂",
    sourceRowId: GANSU_ID,
  }),
];

const evidence = [
  {
    identityKind: "formula",
    code: "CLINIC-INCOMPAT",
    releaseId: RELEASE_ID,
    version: "clinic-authored-v1",
    contentSha256: "c".repeat(64),
  },
];

describe("bindPublishedTcmFormulaComposition", () => {
  it("binds published herb lines with amount and processing source version", () => {
    const result = bindPublishedTcmFormulaComposition({
      kind: "TCM_FORMULA",
      code: "CLINIC-INCOMPAT",
      evidence,
      release: release(),
      formulas: [formula()],
      herbIdentities: herbs,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.formulaComposition).toEqual([
      {
        herbCode: "gancao",
        herbName: "甘草",
        role: "JUN",
        amountG: "6",
        processing: "RAW",
        processingSourceVersion: tcmProcessingCatalogVersion,
      },
      {
        herbCode: "gansui",
        herbName: "甘遂",
        role: "ZUO",
        amountG: "1.5",
        processing: "PREPARED",
        processingSourceVersion: tcmProcessingCatalogVersion,
      },
    ]);
  });

  it("abstains a revoked or unpublished release", () => {
    const result = bindPublishedTcmFormulaComposition({
      kind: "TCM_FORMULA",
      code: "CLINIC-INCOMPAT",
      evidence,
      release: release({ status: "REVOKED" }),
      formulas: [formula()],
      herbIdentities: herbs,
    });
    expect(result).toEqual({
      ok: false,
      code: TCM_FORMULA_RELEASE_NOT_CURRENT,
    });
  });

  it("abstains when evidence version does not match the current release", () => {
    const result = bindPublishedTcmFormulaComposition({
      kind: "TCM_FORMULA",
      code: "CLINIC-INCOMPAT",
      evidence: [{ ...evidence[0]!, version: "clinic-authored-v0" }],
      release: release(),
      formulas: [formula()],
      herbIdentities: herbs,
    });
    expect(result).toEqual({
      ok: false,
      code: TCM_FORMULA_VERSION_MISMATCH,
    });
  });

  it("abstains duplicate formula codes in the same release", () => {
    const result = bindPublishedTcmFormulaComposition({
      kind: "TCM_FORMULA",
      code: "CLINIC-INCOMPAT",
      evidence,
      release: release(),
      formulas: [formula(), formula({ id: "formula-2" })],
      herbIdentities: herbs,
    });
    expect(result).toEqual({
      ok: false,
      code: TCM_FORMULA_AMBIGUOUS_IDENTITY,
    });
  });

  it("does not invent composition when the herb source is missing", () => {
    const result = bindPublishedTcmFormulaComposition({
      kind: "TCM_FORMULA",
      code: "CLINIC-INCOMPAT",
      evidence,
      release: release(),
      formulas: [formula()],
      herbIdentities: [herbs[0]!],
    });
    expect(result).toEqual({
      ok: false,
      code: TCM_FORMULA_COMPOSITION_UNEXPANDED,
    });
  });
});
