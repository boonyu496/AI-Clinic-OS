import { describe, expect, it } from "vitest";
import { clinicP0CrossCheckCandidatePin } from "../adapters/safety/clinic-p0-cross-check-rule-pack.js";
import { clinicP0TcmCoreCandidatePin } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import {
  clinicP0CrossCheckCandidateIdentity,
  clinicP0TcmCoreCandidateIdentity,
  evaluateProposedRulePackChange,
  productionSignedPins,
} from "./safety-rule-pack-governance.js";

describe("ACI-0287 unsigned rule-pack boundary", () => {
  it("keeps unsigned TCM and cross-check candidates out of production pins", () => {
    expect(Object.keys(productionSignedPins)).toEqual(["clinic.p0.core"]);
    expect(clinicP0TcmCoreCandidatePin().productionPinned).toBe(false);
    expect(clinicP0CrossCheckCandidatePin().productionPinned).toBe(false);
    expect(clinicP0TcmCoreCandidateIdentity.contentHash).toBe(
      clinicP0TcmCoreCandidatePin().contentHash,
    );
    expect(clinicP0CrossCheckCandidateIdentity.contentHash).toBe(
      clinicP0CrossCheckCandidatePin().contentHash,
    );
  });

  it.each([
    ["clinic.p0.tcm-core", clinicP0TcmCoreCandidatePin().contentHash],
    ["clinic.p0.cross-check", clinicP0CrossCheckCandidatePin().contentHash],
  ])(
    "rejects unsigned current %s even with caller confirmation",
    (rulePackId, contentHash) => {
      expect(
        evaluateProposedRulePackChange({
          proposed: { rulePackId, rulePackVersion: "1", contentHash },
          clinicDoctorConfirmed: true,
        }),
      ).toEqual({ outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" });
    },
  );

  it.each(["clinic.p0.tcm-core", "clinic.p0.cross-check"])(
    "keeps new %s versions unsigned even with caller confirmation",
    (rulePackId) => {
      expect(
        evaluateProposedRulePackChange({
          proposed: {
            rulePackId,
            rulePackVersion: "2",
            contentHash: "b".repeat(64),
          },
          clinicDoctorConfirmed: true,
        }),
      ).toEqual({ outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" });
    },
  );
});
