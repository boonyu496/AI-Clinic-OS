import { describe, expect, it } from "vitest";
import {
  expandTcmCandidateForSafety,
  TCM_AMOUNT_NOT_ESTABLISHED,
  TCM_FORMULA_COMPOSITION_UNEXPANDED,
  TCM_PROCESSING_NOT_ESTABLISHED,
} from "./tcm-formula-expansion.js";

describe("expandTcmCandidateForSafety", () => {
  it("abstains when a formula has only a name and cannot expand composition", () => {
    const result = expandTcmCandidateForSafety({
      kind: "TCM_FORMULA",
      candidateId: "l4:formula:cold",
      code: "CLINIC-COLD",
      displayName: "感冒方",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe(TCM_FORMULA_COMPOSITION_UNEXPANDED);
    expect(result.herbs).toBeUndefined();
  });

  it("does not invent a 9g dose when amountG is missing", () => {
    const result = expandTcmCandidateForSafety({
      kind: "TCM_FORMULA",
      candidateId: "l4:formula:cold",
      code: "CLINIC-COLD",
      displayName: "感冒方",
      formulaComposition: [
        {
          herbCode: "gancao",
          herbName: "甘草",
          processing: "RAW",
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe(TCM_AMOUNT_NOT_ESTABLISHED);
    expect(JSON.stringify(result)).not.toContain('"9"');
  });

  it("abstains when processing evidence is not established", () => {
    const result = expandTcmCandidateForSafety({
      kind: "TCM_FORMULA",
      candidateId: "l4:formula:cold",
      code: "CLINIC-COLD",
      displayName: "感冒方",
      formulaComposition: [
        {
          herbCode: "gancao",
          herbName: "甘草",
          amountG: "6",
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe(TCM_PROCESSING_NOT_ESTABLISHED);
  });

  it("expands a complete formula into herb lines without defaulting doses", () => {
    const result = expandTcmCandidateForSafety({
      kind: "TCM_FORMULA",
      candidateId: "l4:formula:incompat",
      code: "CLINIC-INCOMPAT",
      displayName: "甘草甘遂方",
      formulaComposition: [
        {
          herbCode: "gancao",
          herbName: "甘草",
          role: "JUN",
          amountG: "6",
          processing: "RAW",
        },
        {
          herbCode: "gansui",
          herbName: "甘遂",
          role: "ZUO",
          amountG: "1.5",
          processing: "PREPARED",
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.herbs).toEqual([
      {
        lineId: "l4:formula:incompat:gancao",
        herbCode: "gancao",
        herbName: "甘草",
        amountG: "6",
      },
      {
        lineId: "l4:formula:incompat:gansui",
        herbCode: "gansui",
        herbName: "甘遂",
        amountG: "1.5",
      },
    ]);
  });

  it("requires explicit amount and processing for a single herb candidate", () => {
    expect(
      expandTcmCandidateForSafety({
        kind: "TCM_HERB",
        candidateId: "l4:herb:gancao",
        code: "gancao",
        displayName: "甘草",
      }).ok,
    ).toBe(false);
    const result = expandTcmCandidateForSafety({
      kind: "TCM_HERB",
      candidateId: "l4:herb:gancao",
      code: "gancao",
      displayName: "甘草",
      herbAmountG: "6",
      herbProcessing: "RAW",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.herbs).toEqual([
      {
        lineId: "l4:herb:gancao",
        herbCode: "gancao",
        herbName: "甘草",
        amountG: "6",
      },
    ]);
  });
});
