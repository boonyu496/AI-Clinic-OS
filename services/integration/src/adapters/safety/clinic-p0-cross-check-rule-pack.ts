import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";

export const clinicP0CrossCheckRulePackId = "clinic.p0.cross-check";
export const clinicP0CrossCheckRulePackVersion = "1";

export interface ClinicP0CrossCheckRulePack {
  rulePackId: typeof clinicP0CrossCheckRulePackId;
  rulePackVersion: typeof clinicP0CrossCheckRulePackVersion;
  license: "FIRST_PARTY_CLINIC_AUTHORED";
  signed: false;
  productionPinned: false;
  coverage: { CROSS_FORMULARY_MIX: "COVERED" };
  pairwiseRules: [];
  contentHash: string;
}

function payload(): Omit<ClinicP0CrossCheckRulePack, "contentHash"> {
  return {
    rulePackId: clinicP0CrossCheckRulePackId,
    rulePackVersion: clinicP0CrossCheckRulePackVersion,
    license: "FIRST_PARTY_CLINIC_AUTHORED",
    signed: false,
    productionPinned: false,
    coverage: { CROSS_FORMULARY_MIX: "COVERED" },
    pairwiseRules: [],
  };
}

export const clinicP0CrossCheckV1ContentHash =
  "4b7df22d32142418987bf5ed2fb281f4c827765c8bcb8b63b89c0fbd212856ab";

export function createClinicP0CrossCheckRulePack(): ClinicP0CrossCheckRulePack {
  const hashed = hashCanonicalJson(payload());
  if (hashed !== clinicP0CrossCheckV1ContentHash) {
    throw new Error(
      "clinic.p0.cross-check 内容哈希与未会签指纹不符，已拒绝加载。",
    );
  }
  return {
    ...payload(),
    contentHash: clinicP0CrossCheckV1ContentHash,
  };
}

export function clinicP0CrossCheckCandidatePin() {
  return {
    rulePackId: clinicP0CrossCheckRulePackId,
    rulePackVersion: clinicP0CrossCheckRulePackVersion,
    contentHash: clinicP0CrossCheckV1ContentHash,
    signed: false as const,
    productionPinned: false as const,
    hasPairwiseCoverage: false as const,
  };
}
