import { describe, expect, it } from "vitest";
import {
  classifyPublishedIngredientCode,
  collectBackgroundCrossFormularyIngredients,
  CROSS_FORMULARY_INGREDIENT_UNEXPANDED,
  CROSS_FORMULARY_UNAVAILABLE,
  evaluateCrossFormularyMix,
} from "./cross-formulary.js";

const unsignedPack = {
  signed: false,
  productionPinned: false,
  hasPairwiseCoverage: false,
};

describe("cross-formulary ingredient mix", () => {
  it("does not treat mixed alternative candidates as simultaneous use", () => {
    expect(
      evaluateCrossFormularyMix({
        background: [],
        candidate: [
          { source: "CANDIDATE", code: "PARACETAMOL", side: "WESTERN" },
        ],
        unexpanded: false,
        pack: unsignedPack,
      }),
    ).toEqual({ outcome: "SINGLE_FORMULARY" });
    expect(
      evaluateCrossFormularyMix({
        background: [],
        candidate: [{ source: "CANDIDATE", code: "gancao", side: "TCM" }],
        unexpanded: false,
        pack: unsignedPack,
      }),
    ).toEqual({ outcome: "SINGLE_FORMULARY" });
  });

  it("abstains when current western medication mixes with a TCM candidate", () => {
    expect(
      evaluateCrossFormularyMix({
        background: [
          {
            source: "CURRENT_MEDICATION",
            code: "AMOXICILLIN",
            side: "WESTERN",
          },
        ],
        candidate: [{ source: "CANDIDATE", code: "gancao", side: "TCM" }],
        unexpanded: false,
        pack: unsignedPack,
      }),
    ).toEqual({ outcome: "ABSTAIN", code: CROSS_FORMULARY_UNAVAILABLE });
  });

  it("abstains when a TCM draft line mixes with a western candidate", () => {
    expect(
      evaluateCrossFormularyMix({
        background: [{ source: "DRAFT", code: "gancao", side: "TCM" }],
        candidate: [
          { source: "CANDIDATE", code: "PARACETAMOL", side: "WESTERN" },
        ],
        unexpanded: false,
        pack: unsignedPack,
      }),
    ).toEqual({ outcome: "ABSTAIN", code: CROSS_FORMULARY_UNAVAILABLE });
  });

  it("abstains when a TCM patent has no expandable composition", () => {
    expect(
      evaluateCrossFormularyMix({
        background: [],
        candidate: [],
        unexpanded: true,
        pack: unsignedPack,
      }),
    ).toEqual({
      outcome: "ABSTAIN",
      code: CROSS_FORMULARY_INGREDIENT_UNEXPANDED,
    });
  });

  it("does not treat an unsigned pack as production coverage", () => {
    expect(
      evaluateCrossFormularyMix({
        background: [
          {
            source: "CURRENT_MEDICATION",
            code: "PARACETAMOL",
            side: "WESTERN",
          },
        ],
        candidate: [{ source: "CANDIDATE", code: "gancao", side: "TCM" }],
        unexpanded: false,
        pack: {
          signed: true,
          productionPinned: false,
          hasPairwiseCoverage: true,
        },
      }),
    ).toEqual({ outcome: "ABSTAIN", code: CROSS_FORMULARY_UNAVAILABLE });
  });

  it("classifies published herb and western codes and refuses patents without composition", () => {
    const herbCodes = new Set(["gancao"]);
    const westernDrugCodes = new Set(["PARACETAMOL"]);
    const tcmPatentCodes = new Set(["PUDILAN"]);
    const formulaCodes = new Set(["XIAOQINGLONG"]);
    expect(
      classifyPublishedIngredientCode({
        code: "gancao",
        source: "DRAFT",
        herbCodes,
        westernDrugCodes,
        tcmPatentCodes,
        formulaCodes,
      }),
    ).toEqual({
      ok: true,
      ingredient: { source: "DRAFT", code: "gancao", side: "TCM" },
    });
    expect(
      classifyPublishedIngredientCode({
        code: "UNKNOWN_CODE",
        source: "CURRENT_MEDICATION",
        herbCodes,
        westernDrugCodes,
        tcmPatentCodes,
        formulaCodes,
      }),
    ).toEqual({
      ok: true,
      ingredient: {
        source: "CURRENT_MEDICATION",
        code: "UNKNOWN_CODE",
        side: "WESTERN",
      },
    });
    expect(
      classifyPublishedIngredientCode({
        code: "PUDILAN",
        source: "CURRENT_MEDICATION",
        herbCodes,
        westernDrugCodes,
        tcmPatentCodes,
        formulaCodes,
      }),
    ).toEqual({ ok: false, code: CROSS_FORMULARY_INGREDIENT_UNEXPANDED });
  });

  it("collects confirmed current meds and draft lines, and fails closed when current meds are not established", () => {
    const index = {
      herbCodes: new Set(["gancao"]),
      westernDrugCodes: new Set(["PARACETAMOL"]),
      tcmPatentCodes: new Set(["PUDILAN"]),
      formulaCodes: new Set(["XIAOQINGLONG"]),
    };
    expect(
      collectBackgroundCrossFormularyIngredients({
        currentMedicationCodes: ["PARACETAMOL"],
        currentMedicationConfirmed: true,
        draftDrugCodes: ["gancao"],
        ...index,
      }),
    ).toEqual({
      ingredients: [
        {
          source: "CURRENT_MEDICATION",
          code: "PARACETAMOL",
          side: "WESTERN",
        },
        { source: "DRAFT", code: "gancao", side: "TCM" },
      ],
      unexpanded: false,
      currentMedicationNotEstablished: false,
    });
    expect(
      collectBackgroundCrossFormularyIngredients({
        currentMedicationCodes: ["PUDILAN"],
        currentMedicationConfirmed: true,
        draftDrugCodes: [],
        ...index,
      }).unexpanded,
    ).toBe(true);
    expect(
      collectBackgroundCrossFormularyIngredients({
        currentMedicationCodes: [],
        currentMedicationConfirmed: false,
        draftDrugCodes: ["gancao"],
        ...index,
      }),
    ).toEqual({
      ingredients: [],
      unexpanded: false,
      currentMedicationNotEstablished: true,
    });
  });
});
