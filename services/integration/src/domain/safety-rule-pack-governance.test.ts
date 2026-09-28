import { describe, expect, it } from "vitest";
import {
  evaluateProposedRulePackChange,
  productionSignedClinicP0CorePin,
  clinicP0TcmCoreCandidateIdentity,
  clinicP0CrossCheckCandidateIdentity,
  productionSignedPins,
  registeredRulePackIdentities,
} from "./safety-rule-pack-governance.js";

describe("production signed rule-pack pin", () => {
  it("locks the clinic-doctor-signed clinic.p0.core v1 identity", () => {
    expect(productionSignedClinicP0CorePin).toEqual({
      rulePackId: "clinic.p0.core",
      rulePackVersion: "1",
      contentHash:
        "fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b",
      signerPrincipalId: "principal-clinic-lead-01",
    });
  });

  it("registers unsigned clinic.p0.tcm-core v1 identity", () => {
    expect(clinicP0TcmCoreCandidateIdentity).toEqual({
      rulePackId: "clinic.p0.tcm-core",
      rulePackVersion: "1",
      contentHash:
        "e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3",
    });
  });

  it("registers unsigned clinic.p0.cross-check v1 identity", () => {
    expect(clinicP0CrossCheckCandidateIdentity).toEqual({
      rulePackId: "clinic.p0.cross-check",
      rulePackVersion: "1",
      contentHash:
        "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8",
    });
  });

  it("registers all three while only the signed core is production pinned", () => {
    expect(Object.keys(registeredRulePackIdentities).sort()).toEqual([
      "clinic.p0.core",
      "clinic.p0.cross-check",
      "clinic.p0.tcm-core",
    ]);
    expect(Object.keys(productionSignedPins)).toEqual(["clinic.p0.core"]);
  });
});

describe("evaluateProposedRulePackChange", () => {
  it("accepts the current signed pin without treating it as a new pack", () => {
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: productionSignedClinicP0CorePin.rulePackId,
          rulePackVersion: productionSignedClinicP0CorePin.rulePackVersion,
          contentHash: productionSignedClinicP0CorePin.contentHash,
        },
        clinicDoctorConfirmed: false,
      }),
    ).toEqual({
      outcome: "CURRENT_PIN",
      pin: productionSignedClinicP0CorePin,
    });
  });

  it("rejects in-place mutation of the signed v1 hash", () => {
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "clinic.p0.core",
          rulePackVersion: "1",
          contentHash: "a".repeat(64),
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "IN_PLACE_MUTATION_FORBIDDEN",
    });
  });

  it("rejects a new version that reuses the old hash or lacks clinic-doctor confirmation", () => {
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "clinic.p0.core",
          rulePackVersion: "2",
          contentHash: productionSignedClinicP0CorePin.contentHash,
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "HASH_REUSED_ACROSS_VERSIONS",
    });
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "clinic.p0.core",
          rulePackVersion: "2",
          contentHash: "b".repeat(64),
        },
        clinicDoctorConfirmed: false,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNSIGNED_PACK_FORBIDDEN",
    });
  });

  it("rejects hospital pharmacy-committee gating and keeps unknown packs out of production", () => {
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "clinic.p0.core",
          rulePackVersion: "2",
          contentHash: "b".repeat(64),
        },
        clinicDoctorConfirmed: true,
        requiresHospitalPharmacyCommittee: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "HOSPITAL_PNT_NOT_REQUIRED",
    });
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "hospital.full.formulary",
          rulePackVersion: "1",
          contentHash: "c".repeat(64),
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "UNKNOWN_PACK_ID" });
  });

  it("records a new version and hash as a candidate that still needs clinic-doctor sign-off", () => {
    const proposed = {
      rulePackId: "clinic.p0.core",
      rulePackVersion: "2",
      contentHash: "d".repeat(64),
    };
    expect(
      evaluateProposedRulePackChange({
        proposed,
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF",
      currentPin: productionSignedClinicP0CorePin,
      proposed,
    });
  });

  it("rejects unsigned TCM and cross-check identities and enforces tamper rules", () => {
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          ...clinicP0TcmCoreCandidateIdentity,
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNSIGNED_PACK_FORBIDDEN",
    });

    expect(
      evaluateProposedRulePackChange({
        proposed: {
          ...clinicP0CrossCheckCandidateIdentity,
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNSIGNED_PACK_FORBIDDEN",
    });

    // TCM core mutation rejected
    expect(
      evaluateProposedRulePackChange({
        proposed: {
          rulePackId: "clinic.p0.tcm-core",
          rulePackVersion: "1",
          contentHash: "e".repeat(64),
        },
        clinicDoctorConfirmed: true,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "IN_PLACE_MUTATION_FORBIDDEN",
    });
  });
});
