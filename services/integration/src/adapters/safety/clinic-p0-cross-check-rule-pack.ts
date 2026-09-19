import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import type { CrossFormularyCoverageState } from "../../domain/cross-formulary.js";

export const clinicP0CrossCheckRulePackId = "clinic.p0.cross-check";
export const clinicP0CrossCheckRulePackVersion = "1";

export class CrossCheckRulePackIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrossCheckRulePackIntegrityError";
  }
}

export interface ClinicP0CrossCheckRulePack {
  rulePackId: typeof clinicP0CrossCheckRulePackId;
  rulePackVersion: typeof clinicP0CrossCheckRulePackVersion;
  license: "FIRST_PARTY_CLINIC_AUTHORED";
  signed: false;
  productionPinned: false;
  coverage: { CROSS_FORMULARY_MIX: CrossFormularyCoverageState };
  pairwiseRules: readonly unknown[];
  contentHash: string;
}

function payload(): Omit<ClinicP0CrossCheckRulePack, "contentHash"> {
  return {
    rulePackId: clinicP0CrossCheckRulePackId,
    rulePackVersion: clinicP0CrossCheckRulePackVersion,
    license: "FIRST_PARTY_CLINIC_AUTHORED",
    signed: false,
    productionPinned: false,
    coverage: { CROSS_FORMULARY_MIX: "NOT_COVERED" },
    pairwiseRules: [],
  };
}

export function assertCrossCheckCoverageConsistency(input: {
  coverage: { CROSS_FORMULARY_MIX: CrossFormularyCoverageState };
  pairwiseRules: readonly unknown[];
}): void {
  if (
    input.coverage.CROSS_FORMULARY_MIX === "COVERED" &&
    input.pairwiseRules.length === 0
  ) {
    throw new CrossCheckRulePackIntegrityError(
      "规则包声明覆盖跨药种混合检查，但 pairwise 规则为空，已失败关闭。",
    );
  }
}

export const clinicP0CrossCheckV1ContentHash =
  "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8";

export function createClinicP0CrossCheckRulePack(): ClinicP0CrossCheckRulePack {
  const body = payload();
  assertCrossCheckCoverageConsistency(body);
  const hashed = hashCanonicalJson(body);
  if (hashed !== clinicP0CrossCheckV1ContentHash) {
    throw new Error(
      "clinic.p0.cross-check 内容哈希与未会签指纹不符，已拒绝加载。",
    );
  }
  return {
    ...body,
    contentHash: clinicP0CrossCheckV1ContentHash,
  };
}

export function clinicP0CrossCheckCandidatePin() {
  const pack = createClinicP0CrossCheckRulePack();
  return {
    rulePackId: pack.rulePackId,
    rulePackVersion: pack.rulePackVersion,
    contentHash: pack.contentHash,
    signed: false as const,
    productionPinned: false as const,
    coverage: pack.coverage.CROSS_FORMULARY_MIX,
    hasPairwiseCoverage: false as const,
  };
}
