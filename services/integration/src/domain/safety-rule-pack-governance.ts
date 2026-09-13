/**
 * Production pin for the clinic-doctor-signed P0 core pack (D-04 / ACI-0191).
 * Changing this pin is not a code-only act: it requires a new version, new
 * content hash, and a fresh clinic-doctor sign-off.
 */
export const productionSignedClinicP0CorePin = {
  rulePackId: "clinic.p0.core",
  rulePackVersion: "1",
  contentHash:
    "fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b",
  signerPrincipalId: "principal-clinic-lead-01",
} as const;

export type ProductionSignedClinicP0CorePin =
  typeof productionSignedClinicP0CorePin;

export type ProposedRulePackIdentity = {
  rulePackId: string;
  rulePackVersion: string;
  contentHash: string;
};

export type RulePackChangeEvaluation =
  | {
      outcome: "CURRENT_PIN";
      pin: ProductionSignedClinicP0CorePin;
    }
  | {
      outcome: "REJECTED";
      reason:
        | "IN_PLACE_MUTATION_FORBIDDEN"
        | "UNSIGNED_PACK_FORBIDDEN"
        | "HASH_REUSED_ACROSS_VERSIONS"
        | "UNKNOWN_PACK_ID"
        | "HOSPITAL_PNT_NOT_REQUIRED";
    }
  | {
      outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF";
      currentPin: ProductionSignedClinicP0CorePin;
      proposed: ProposedRulePackIdentity;
    };

export function evaluateProposedRulePackChange(input: {
  proposed: ProposedRulePackIdentity;
  clinicDoctorConfirmed: boolean;
  requiresHospitalPharmacyCommittee?: boolean;
}): RulePackChangeEvaluation {
  const pin = productionSignedClinicP0CorePin;
  if (input.requiresHospitalPharmacyCommittee) {
    return { outcome: "REJECTED", reason: "HOSPITAL_PNT_NOT_REQUIRED" };
  }
  if (input.proposed.rulePackId !== pin.rulePackId) {
    return { outcome: "REJECTED", reason: "UNKNOWN_PACK_ID" };
  }
  if (
    input.proposed.rulePackVersion === pin.rulePackVersion &&
    input.proposed.contentHash === pin.contentHash
  ) {
    return { outcome: "CURRENT_PIN", pin };
  }
  if (
    input.proposed.rulePackVersion === pin.rulePackVersion &&
    input.proposed.contentHash !== pin.contentHash
  ) {
    return { outcome: "REJECTED", reason: "IN_PLACE_MUTATION_FORBIDDEN" };
  }
  if (input.proposed.contentHash === pin.contentHash) {
    return { outcome: "REJECTED", reason: "HASH_REUSED_ACROSS_VERSIONS" };
  }
  if (!input.clinicDoctorConfirmed) {
    return { outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" };
  }
  return {
    outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF",
    currentPin: pin,
    proposed: input.proposed,
  };
}
