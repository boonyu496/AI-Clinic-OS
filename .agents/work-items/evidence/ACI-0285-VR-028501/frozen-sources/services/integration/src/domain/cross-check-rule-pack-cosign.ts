import { clinicP0CrossCheckCandidatePin } from "../adapters/safety/clinic-p0-cross-check-rule-pack.js";
import type { CrossFormularyPackPin } from "./cross-formulary.js";

/**
 * Cross-formulary rule-pack co-sign is a clinic-doctor human gate.
 * Software flags cannot pin production or invent pairwise interactions.
 */
export const crossCheckRulePackCoSignStatus = "BLOCKED" as const;

export function unsignedCrossCheckSafetyIdentity(): {
  rulePackId: string;
  rulePackVersion: string;
  contentHash: string;
} & CrossFormularyPackPin {
  const pin = clinicP0CrossCheckCandidatePin();
  return {
    rulePackId: pin.rulePackId,
    rulePackVersion: pin.rulePackVersion,
    contentHash: pin.contentHash,
    signed: false,
    productionPinned: false,
    coverage: pin.coverage,
    hasPairwiseCoverage: false,
  };
}

export function crossCheckProductionEnablement(input?: {
  softwareFlag?: boolean;
  unsignedEnginePass?: boolean;
}): {
  signed: false;
  productionPinned: false;
  coSignStatus: typeof crossCheckRulePackCoSignStatus;
  hasPairwiseCoverage: false;
} {
  const softwareTriedToEnable = Boolean(
    input?.softwareFlag || input?.unsignedEnginePass,
  );
  void softwareTriedToEnable;
  return {
    signed: false,
    productionPinned: false,
    coSignStatus: crossCheckRulePackCoSignStatus,
    hasPairwiseCoverage: false,
  };
}
