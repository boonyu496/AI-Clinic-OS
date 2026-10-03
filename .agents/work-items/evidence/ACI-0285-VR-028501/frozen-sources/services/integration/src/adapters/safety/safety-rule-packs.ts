import {
  safetyCheckKinds,
  safetyRulePackSchema,
  type RuleCoverageState,
  type SafetyRulePack,
} from "../../domain/prescription-safety.js";
import {
  canonicalJson,
  hashCanonicalJson,
} from "../../domain/canonical-json-hash.js";

export { hashCanonicalJson };

export function canonicalRulePackPayload(
  pack: Omit<SafetyRulePack, "contentHash">,
): string {
  return canonicalJson(pack);
}

export function hashRulePackPayload(
  pack: Omit<SafetyRulePack, "contentHash">,
): string {
  return hashCanonicalJson(pack);
}

export function withContentHash(
  pack: Omit<SafetyRulePack, "contentHash">,
): SafetyRulePack {
  return safetyRulePackSchema.parse({
    ...pack,
    contentHash: hashRulePackPayload(pack),
  });
}

function coverage(state: RuleCoverageState): SafetyRulePack["coverage"] {
  return Object.fromEntries(
    safetyCheckKinds.map((kind) => [kind, state]),
  ) as SafetyRulePack["coverage"];
}

export function createEmptyClinicRulePack(): SafetyRulePack {
  return withContentHash({
    rulePackId: "clinic.local.empty",
    rulePackVersion: "0",
    license: "FIRST_PARTY_CLINIC_AUTHORED",
    coverage: coverage("NOT_COVERED"),
    coreDrugCodes: [],
    allergyRules: [],
    contraindicationRules: [],
    interactionRules: [],
    duplicateGroups: [],
    doseRules: [],
    ageRules: [],
    pregnancyRules: [],
    hepaticRules: [],
    renalRules: [],
    routeRules: [],
    frequencyRules: [],
    durationRules: [],
    redFlagRules: [],
  });
}

export function createSyntheticTestRulePack(): SafetyRulePack {
  return withContentHash({
    rulePackId: "synthetic.test.safety-pack",
    rulePackVersion: "1",
    license: "SYNTHETIC_TEST_ONLY",
    coverage: coverage("COVERED"),
    coreDrugCodes: [
      "SYN.AMOX",
      "SYN.METF",
      "SYN.WARF",
      "SYN.ASPIRIN",
      "SYN.IBU",
      "SYN.TETR",
      "SYN.DIGOX",
      "SYN.ACEI",
    ],
    allergyRules: [{ drugCode: "SYN.AMOX", allergenCode: "SYN.PENICILLIN" }],
    contraindicationRules: [
      { drugCode: "SYN.METF", conditionCode: "SYN.LACTIC_ACIDOSIS_RISK" },
    ],
    interactionRules: [{ drugCodeA: "SYN.WARF", drugCodeB: "SYN.ASPIRIN" }],
    duplicateGroups: [
      { drugCode: "SYN.ASPIRIN", groupId: "SYN.NSAID" },
      { drugCode: "SYN.IBU", groupId: "SYN.NSAID" },
      { drugCode: "SYN.WARF", groupId: "SYN.ANTICOAG" },
    ],
    doseRules: [
      {
        drugCode: "SYN.AMOX",
        minAmount: "250",
        maxAmount: "1000",
        unit: "mg",
      },
    ],
    ageRules: [
      { drugCode: "SYN.TETR", minAgeYears: 8 },
      { drugCode: "SYN.DIGOX", maxAgeYears: 75 },
    ],
    pregnancyRules: [
      {
        drugCode: "SYN.ACEI",
        pregnancyBlocked: true,
        lactationBlocked: true,
      },
      {
        drugCode: "SYN.TETR",
        pregnancyBlocked: true,
        lactationBlocked: false,
      },
    ],
    hepaticRules: [{ drugCode: "SYN.WARF", impairedBlocked: true }],
    renalRules: [{ drugCode: "SYN.METF", impairedBlocked: true }],
    routeRules: [{ drugCode: "SYN.AMOX", allowedRoutes: ["oral"] }],
    frequencyRules: [
      { drugCode: "SYN.AMOX", allowedFrequencies: ["bid", "tid"] },
    ],
    durationRules: [{ drugCode: "SYN.AMOX", minDays: "1", maxDays: "14" }],
    redFlagRules: [
      { drugCode: "SYN.DIGOX", redFlagCode: "SYN.SEVERE_BRADYCARDIA" },
    ],
  });
}
