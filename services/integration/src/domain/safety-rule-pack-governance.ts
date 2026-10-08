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

export const clinicP0TcmCoreCandidateIdentity = {
  rulePackId: "clinic.p0.tcm-core",
  rulePackVersion: "1",
  contentHash:
    "e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3",
} as const;

export const clinicP0CrossCheckCandidateIdentity = {
  rulePackId: "clinic.p0.cross-check",
  rulePackVersion: "1",
  contentHash:
    "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8",
} as const;

export const productionSignedPins = {
  "clinic.p0.core": productionSignedClinicP0CorePin,
} as const;

/** Registration identifies candidates; it does not confer a clinical signature. */
export const registeredRulePackIdentities = {
  "clinic.p0.core": productionSignedClinicP0CorePin,
  "clinic.p0.tcm-core": clinicP0TcmCoreCandidateIdentity,
  "clinic.p0.cross-check": clinicP0CrossCheckCandidateIdentity,
} as const;

export type ProductionSignedClinicP0CorePin =
  typeof productionSignedClinicP0CorePin;

export type ProductionSignedPin =
  (typeof productionSignedPins)[keyof typeof productionSignedPins];

export type ProposedRulePackIdentity = {
  rulePackId: string;
  rulePackVersion: string;
  contentHash: string;
};

export type RulePackChangeEvaluation =
  | {
      outcome: "CURRENT_PIN";
      pin: ProductionSignedPin;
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
      currentPin: ProductionSignedPin;
      proposed: ProposedRulePackIdentity;
    };

export function evaluateProposedRulePackChange(input: {
  proposed: ProposedRulePackIdentity;
  clinicDoctorConfirmed: boolean;
  requiresHospitalPharmacyCommittee?: boolean;
}): RulePackChangeEvaluation {
  if (input.requiresHospitalPharmacyCommittee) {
    return { outcome: "REJECTED", reason: "HOSPITAL_PNT_NOT_REQUIRED" };
  }
  const registered =
    registeredRulePackIdentities[
      input.proposed.rulePackId as keyof typeof registeredRulePackIdentities
    ];
  if (!registered) {
    return { outcome: "REJECTED", reason: "UNKNOWN_PACK_ID" };
  }
  if (
    input.proposed.rulePackVersion === registered.rulePackVersion &&
    input.proposed.contentHash === registered.contentHash
  ) {
    const pin =
      productionSignedPins[
        input.proposed.rulePackId as keyof typeof productionSignedPins
      ];
    if (!pin) {
      return { outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" };
    }
    return { outcome: "CURRENT_PIN", pin };
  }
  if (
    input.proposed.rulePackVersion === registered.rulePackVersion &&
    input.proposed.contentHash !== registered.contentHash
  ) {
    return { outcome: "REJECTED", reason: "IN_PLACE_MUTATION_FORBIDDEN" };
  }
  if (input.proposed.contentHash === registered.contentHash) {
    return { outcome: "REJECTED", reason: "HASH_REUSED_ACROSS_VERSIONS" };
  }
  const pin =
    productionSignedPins[
      input.proposed.rulePackId as keyof typeof productionSignedPins
    ];
  if (!pin || !input.clinicDoctorConfirmed) {
    return { outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" };
  }
  return {
    outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF",
    currentPin: pin,
    proposed: input.proposed,
  };
}
