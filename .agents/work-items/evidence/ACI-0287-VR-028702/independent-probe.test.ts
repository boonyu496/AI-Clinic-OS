/**
 * Independent review probe for ACI-0287 / VR-028702.
 * Reviewer evidence only; not part of the candidate.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  clinicP0CrossCheckCandidatePin,
  createClinicP0CrossCheckRulePack,
} from "../adapters/safety/clinic-p0-cross-check-rule-pack.js";
import {
  clinicP0TcmCoreCandidatePin,
  loadCandidateClinicP0TcmCoreRulePack,
} from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import {
  clinicP0CrossCheckCandidateIdentity,
  clinicP0TcmCoreCandidateIdentity,
  evaluateProposedRulePackChange,
  productionSignedPins,
} from "./safety-rule-pack-governance.js";

const resources = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../resources/safety",
);

describe("ACI-0287 independent hash and pin probe", () => {
  it("recomputes the cross-check body and keeps it unpinned", () => {
    const raw = JSON.parse(
      readFileSync(join(resources, "clinic-p0-cross-check-v1.json"), "utf8"),
    ) as Record<string, unknown>;
    const { contentHash, ...body } = raw;
    const recomputed = hashCanonicalJson(body);
    expect(recomputed).toBe(contentHash);
    expect(recomputed).toBe(clinicP0CrossCheckCandidateIdentity.contentHash);
    expect(createClinicP0CrossCheckRulePack().pairwiseRules).toEqual([]);
    expect(clinicP0CrossCheckCandidatePin()).toMatchObject({
      signed: false,
      productionPinned: false,
      coverage: "NOT_COVERED",
    });
  });

  it("recomputes the TCM candidate file hash and keeps it unpinned", () => {
    const raw = JSON.parse(
      readFileSync(join(resources, "clinic-p0-tcm-core-v1.json"), "utf8"),
    ) as Record<string, unknown>;
    const { contentHash, ...body } = raw;
    expect(hashCanonicalJson(body)).toBe(contentHash);
    expect(contentHash).toBe(clinicP0TcmCoreCandidateIdentity.contentHash);
    expect(loadCandidateClinicP0TcmCoreRulePack().contentHash).toBe(contentHash);
    expect(clinicP0TcmCoreCandidatePin().productionPinned).toBe(false);
    expect(Object.keys(productionSignedPins)).toEqual(["clinic.p0.core"]);
  });

  it("does not promote either unsigned pack when the caller claims confirmation", () => {
    for (const identity of [
      clinicP0TcmCoreCandidateIdentity,
      clinicP0CrossCheckCandidateIdentity,
    ]) {
      expect(
        evaluateProposedRulePackChange({
          proposed: { ...identity },
          clinicDoctorConfirmed: true,
        }),
      ).toEqual({ outcome: "REJECTED", reason: "UNSIGNED_PACK_FORBIDDEN" });
    }
  });
});
