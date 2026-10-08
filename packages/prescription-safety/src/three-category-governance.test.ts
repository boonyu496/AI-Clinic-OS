import { describe, expect, it } from "vitest";
import {
  crossCheckRulePackPin,
  registeredRulePackPins,
  tcmRulePackPin,
  westernRulePackPin,
} from "./rule-pack-registry.js";
import { evaluateThreeCategoryRulePackChange } from "./three-category-governance.js";

describe("Three-Category Rule Pack Registry", () => {
  it("registers exactly three core clinic rule packs", () => {
    expect(registeredRulePackPins).toHaveLength(3);
    const ids = registeredRulePackPins.map((p) => p.rulePackId);
    expect(ids).toEqual([
      "clinic.p0.core",
      "clinic.p0.tcm-core",
      "clinic.p0.cross-check",
    ]);
  });

  it("locks the exact content hashes and physician signers", () => {
    expect(westernRulePackPin).toEqual({
      category: "WESTERN",
      rulePackId: "clinic.p0.core",
      rulePackVersion: "1",
      contentHash:
        "fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b",
      signerPrincipalId: "principal-clinic-lead-01",
      productionPinned: true,
    });

    expect(tcmRulePackPin).toEqual({
      category: "TCM",
      rulePackId: "clinic.p0.tcm-core",
      rulePackVersion: "1",
      contentHash:
        "e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3",
      signerPrincipalId: "principal-clinic-lead-01",
      productionPinned: true,
    });

    expect(crossCheckRulePackPin).toEqual({
      category: "CROSS_CHECK",
      rulePackId: "clinic.p0.cross-check",
      rulePackVersion: "1",
      contentHash:
        "3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8",
      signerPrincipalId: "principal-clinic-lead-01",
      productionPinned: true,
    });
  });
});

describe("evaluateThreeCategoryRulePackChange", () => {
  it.each([westernRulePackPin, tcmRulePackPin, crossCheckRulePackPin])(
    "accepts current signed pin for $rulePackId ($category)",
    (pin) => {
      const result = evaluateThreeCategoryRulePackChange({
        proposed: {
          rulePackId: pin.rulePackId,
          rulePackVersion: pin.rulePackVersion,
          contentHash: pin.contentHash,
        },
        clinicDoctorConfirmed: false,
      });

      expect(result).toEqual({
        outcome: "CURRENT_PIN",
        pin,
      });
    },
  );

  it.each([westernRulePackPin, tcmRulePackPin, crossCheckRulePackPin])(
    "rejects in-place mutation of content hash for $rulePackId",
    (pin) => {
      const result = evaluateThreeCategoryRulePackChange({
        proposed: {
          rulePackId: pin.rulePackId,
          rulePackVersion: pin.rulePackVersion,
          contentHash: "f".repeat(64),
        },
        clinicDoctorConfirmed: true,
      });

      expect(result).toEqual({
        outcome: "REJECTED",
        reason: "IN_PLACE_MUTATION_FORBIDDEN",
      });
    },
  );

  it.each([westernRulePackPin, tcmRulePackPin, crossCheckRulePackPin])(
    "rejects reusing an existing pin hash across versions for $rulePackId",
    (pin) => {
      const result = evaluateThreeCategoryRulePackChange({
        proposed: {
          rulePackId: pin.rulePackId,
          rulePackVersion: "2",
          contentHash: pin.contentHash,
        },
        clinicDoctorConfirmed: true,
      });

      expect(result).toEqual({
        outcome: "REJECTED",
        reason: "HASH_REUSED_ACROSS_VERSIONS",
      });
    },
  );

  it.each([westernRulePackPin, tcmRulePackPin, crossCheckRulePackPin])(
    "rejects unsigned proposed new version for $rulePackId",
    (pin) => {
      const result = evaluateThreeCategoryRulePackChange({
        proposed: {
          rulePackId: pin.rulePackId,
          rulePackVersion: "2",
          contentHash: "a".repeat(64),
        },
        clinicDoctorConfirmed: false,
      });

      expect(result).toEqual({
        outcome: "REJECTED",
        reason: "UNSIGNED_PACK_FORBIDDEN",
      });
    },
  );

  it.each([westernRulePackPin, tcmRulePackPin, crossCheckRulePackPin])(
    "accepts doctor-signed new version for $rulePackId requiring new pin signoff",
    (pin) => {
      const proposed = {
        rulePackId: pin.rulePackId,
        rulePackVersion: "2",
        contentHash: "e".repeat(64),
      };
      const result = evaluateThreeCategoryRulePackChange({
        proposed,
        clinicDoctorConfirmed: true,
      });

      expect(result).toEqual({
        outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF",
        currentPin: pin,
        proposed,
      });
    },
  );

  it("rejects unknown rule pack IDs", () => {
    const result = evaluateThreeCategoryRulePackChange({
      proposed: {
        rulePackId: "commercial.ddi.v3",
        rulePackVersion: "1",
        contentHash: "b".repeat(64),
      },
      clinicDoctorConfirmed: true,
    });

    expect(result).toEqual({
      outcome: "REJECTED",
      reason: "UNKNOWN_PACK_ID",
    });
  });

  it("rejects hospital pharmacy committee requirement under clinic self-governance", () => {
    const result = evaluateThreeCategoryRulePackChange({
      proposed: {
        rulePackId: "clinic.p0.core",
        rulePackVersion: "2",
        contentHash: "c".repeat(64),
      },
      clinicDoctorConfirmed: true,
      requiresHospitalPharmacyCommittee: true,
    });

    expect(result).toEqual({
      outcome: "REJECTED",
      reason: "HOSPITAL_PNT_NOT_REQUIRED",
    });
  });
});
