export const CROSS_FORMULARY_UNAVAILABLE = "CROSS_FORMULARY_UNAVAILABLE";
export const CROSS_FORMULARY_INGREDIENT_UNEXPANDED =
  "CROSS_FORMULARY_INGREDIENT_UNEXPANDED";

export const crossFormularyIngredientSides = ["WESTERN", "TCM"] as const;
export type CrossFormularyIngredientSide =
  (typeof crossFormularyIngredientSides)[number];

export const crossFormularyIngredientSources = [
  "CURRENT_MEDICATION",
  "DRAFT",
  "CANDIDATE",
] as const;
export type CrossFormularyIngredientSource =
  (typeof crossFormularyIngredientSources)[number];

export interface CrossFormularyIngredient {
  source: CrossFormularyIngredientSource;
  code: string;
  side: CrossFormularyIngredientSide;
}

export interface CrossFormularyPackPin {
  signed: boolean;
  productionPinned: boolean;
  hasPairwiseCoverage: boolean;
}

export type CrossFormularyAbstentionCode =
  | typeof CROSS_FORMULARY_UNAVAILABLE
  | typeof CROSS_FORMULARY_INGREDIENT_UNEXPANDED;

export type CrossFormularyMixDecision =
  | { outcome: "SINGLE_FORMULARY" }
  | {
      outcome: "ABSTAIN";
      code: CrossFormularyAbstentionCode;
    };

export function evaluateCrossFormularyMix(input: {
  background: readonly CrossFormularyIngredient[];
  candidate: readonly CrossFormularyIngredient[];
  unexpanded: boolean;
  currentMedicationNotEstablished?: boolean;
  pack: CrossFormularyPackPin;
}): CrossFormularyMixDecision {
  if (input.unexpanded || input.currentMedicationNotEstablished === true) {
    return { outcome: "ABSTAIN", code: CROSS_FORMULARY_INGREDIENT_UNEXPANDED };
  }
  const combined = [...input.background, ...input.candidate];
  const hasWestern = combined.some((item) => item.side === "WESTERN");
  const hasTcm = combined.some((item) => item.side === "TCM");
  if (!hasWestern || !hasTcm) {
    return { outcome: "SINGLE_FORMULARY" };
  }
  if (
    input.pack.signed === true &&
    input.pack.productionPinned === true &&
    input.pack.hasPairwiseCoverage === true
  ) {
    return { outcome: "SINGLE_FORMULARY" };
  }
  return { outcome: "ABSTAIN", code: CROSS_FORMULARY_UNAVAILABLE };
}

export function collectBackgroundCrossFormularyIngredients(input: {
  currentMedicationCodes: readonly string[];
  currentMedicationConfirmed: boolean;
  draftDrugCodes: readonly string[];
  herbCodes: ReadonlySet<string>;
  westernDrugCodes: ReadonlySet<string>;
  tcmPatentCodes: ReadonlySet<string>;
  formulaCodes: ReadonlySet<string>;
}): {
  ingredients: CrossFormularyIngredient[];
  unexpanded: boolean;
  currentMedicationNotEstablished: boolean;
} {
  if (!input.currentMedicationConfirmed) {
    return {
      ingredients: [],
      unexpanded: false,
      currentMedicationNotEstablished: true,
    };
  }
  const ingredients: CrossFormularyIngredient[] = [];
  let unexpanded = false;
  const add = (code: string, source: CrossFormularyIngredientSource): void => {
    const classified = classifyPublishedIngredientCode({
      code,
      source,
      herbCodes: input.herbCodes,
      westernDrugCodes: input.westernDrugCodes,
      tcmPatentCodes: input.tcmPatentCodes,
      formulaCodes: input.formulaCodes,
    });
    if (!classified.ok) {
      unexpanded = true;
      return;
    }
    ingredients.push(classified.ingredient);
  };
  for (const code of input.currentMedicationCodes) {
    add(code, "CURRENT_MEDICATION");
  }
  for (const code of input.draftDrugCodes) {
    add(code, "DRAFT");
  }
  return {
    ingredients,
    unexpanded,
    currentMedicationNotEstablished: false,
  };
}

export function classifyPublishedIngredientCode(input: {
  code: string;
  source: CrossFormularyIngredientSource;
  herbCodes: ReadonlySet<string>;
  westernDrugCodes: ReadonlySet<string>;
  tcmPatentCodes: ReadonlySet<string>;
  formulaCodes: ReadonlySet<string>;
}):
  | { ok: true; ingredient: CrossFormularyIngredient }
  | { ok: false; code: typeof CROSS_FORMULARY_INGREDIENT_UNEXPANDED } {
  void input.westernDrugCodes;
  const code = input.code.trim();
  if (input.tcmPatentCodes.has(code) || input.formulaCodes.has(code)) {
    return { ok: false, code: CROSS_FORMULARY_INGREDIENT_UNEXPANDED };
  }
  if (input.herbCodes.has(code)) {
    return {
      ok: true,
      ingredient: { source: input.source, code, side: "TCM" },
    };
  }
  return {
    ok: true,
    ingredient: { source: input.source, code, side: "WESTERN" },
  };
}
