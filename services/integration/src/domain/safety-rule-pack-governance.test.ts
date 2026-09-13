import { describe, expect, it } from "vitest";
import {
  evaluateProposedRulePackChange,
  productionSignedClinicP0CorePin,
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
});
