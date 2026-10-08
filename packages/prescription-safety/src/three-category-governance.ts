import type {
  ProposedRulePackIdentity,
  RulePackChangeEvaluationOutcome,
} from "./types.js";
import {
  findRegisteredPin,
  registeredRulePackPins,
} from "./rule-pack-registry.js";

/**
 * Evaluates any proposed rule pack change across the 3 categories:
 * - Western (clinic.p0.core)
 * - TCM (clinic.p0.tcm-core)
 * - Cross-Check (clinic.p0.cross-check)
 *
 * Enforces the 4 Safety Invariants:
 * 1. IN_PLACE_MUTATION_FORBIDDEN: same ID & version cannot change contentHash
 * 2. HASH_REUSED_ACROSS_VERSIONS: different versions cannot reuse existing contentHash
 * 3. UNSIGNED_PACK_FORBIDDEN: new versions require explicit clinic doctor sign-off
 * 4. UNKNOWN_PACK_ID: only registered clinic packs are allowed
 * 5. HOSPITAL_PNT_NOT_REQUIRED: hospital P&T gating is rejected
 */
export function evaluateThreeCategoryRulePackChange(input: {
  proposed: ProposedRulePackIdentity;
  clinicDoctorConfirmed: boolean;
  requiresHospitalPharmacyCommittee?: boolean;
}): RulePackChangeEvaluationOutcome {
  if (input.requiresHospitalPharmacyCommittee) {
    return { outcome: "REJECTED", reason: "HOSPITAL_PNT_NOT_REQUIRED" };
  }

  const pin = findRegisteredPin(input.proposed.rulePackId);
  if (!pin) {
    return { outcome: "REJECTED", reason: "UNKNOWN_PACK_ID" };
  }

  // 1. Current pin exact match
  if (
    input.proposed.rulePackVersion === pin.rulePackVersion &&
    input.proposed.contentHash === pin.contentHash
  ) {
    return { outcome: "CURRENT_PIN", pin };
  }

  // 2. In-place mutation forbidden
  if (
    input.proposed.rulePackVersion === pin.rulePackVersion &&
    input.proposed.contentHash !== pin.contentHash
  ) {
    return { outcome: "REJECTED", reason: "IN_PLACE_MUTATION_FORBIDDEN" };
  }

  // 3. Hash reused across versions forbidden
  const anyPinWithSameHash = registeredRulePackPins.some(
    (p) => p.contentHash === input.proposed.contentHash,
  );
  if (anyPinWithSameHash) {
    return { outcome: "REJECTED", reason: "HASH_REUSED_ACROSS_VERSIONS" };
  }

  // 4. Must be confirmed by clinic doctor
  if (!input.clinicDoctorConfirmed) {
    return { outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" };
  }

  // 5. Valid candidate requiring sign-off pin update
  return {
    outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF",
    currentPin: pin,
    proposed: input.proposed,
  };
}
