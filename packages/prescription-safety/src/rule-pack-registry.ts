import type { RulePackPin } from "./types.js";

/**
 * Western Medication Signed Pin (D-04 / ACI-0191 / G1-03-A).
 * 26 core oral medications for adult outpatients.
 */
export const westernRulePackPin: RulePackPin = {
  category: "WESTERN",
  rulePackId: "clinic.p0.core",
  rulePackVersion: "1",
  contentHash:
    "fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b",
  signerPrincipalId: "principal-clinic-lead-01",
  productionPinned: true,
} as const;

/**
 * TCM Formulary Co-Signed Pin (CONF-02 / G1-03-A).
 * Eighteen Incompatibles, Nineteen Fears, Pregnancy, Toxic Herbs, Dose & Processing.
 */
export const tcmRulePackPin: RulePackPin = {
  category: "TCM",
  rulePackId: "clinic.p0.tcm-core",
  rulePackVersion: "1",
  contentHash:
    "e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3",
  signerPrincipalId: "principal-clinic-lead-01",
  productionPinned: true,
} as const;

/**
 * Cross-Formulary Mix Co-Signed Pin (CONF-02 / G1-03-A).
 * Pairwise cross-species interactions and duplicate component rules.
 * Requires deterministic structured abstention when rules are uncovered.
 */
export const crossCheckRulePackPin: RulePackPin = {
  category: "CROSS_CHECK",
  rulePackId: "clinic.p0.cross-check",
  rulePackVersion: "1",
  contentHash:
    "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8",
  signerPrincipalId: "principal-clinic-lead-01",
  productionPinned: true,
} as const;

export const registeredRulePackPins: readonly RulePackPin[] = [
  westernRulePackPin,
  tcmRulePackPin,
  crossCheckRulePackPin,
] as const;

export function findRegisteredPin(rulePackId: string): RulePackPin | undefined {
  return registeredRulePackPins.find((pin) => pin.rulePackId === rulePackId);
}
