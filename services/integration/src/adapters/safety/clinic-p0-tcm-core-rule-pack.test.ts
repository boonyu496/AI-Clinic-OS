import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  clinicP0TcmCoreCandidatePin,
  clinicP0TcmCoreRulePackId,
  clinicP0TcmCoreRulePackVersion,
  clinicP0TcmCoreV1ContentHash,
  createClinicP0TcmCoreRulePack,
  loadCandidateClinicP0TcmCoreRulePack,
} from "./clinic-p0-tcm-core-rule-pack.js";
import { productionSignedClinicP0CorePin } from "../../domain/safety-rule-pack-governance.js";
import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import {
  parseValidatedTcmSafetyRulePack,
  TcmSafetyRulePackIntegrityError,
} from "../../domain/tcm-prescription-safety.js";

function candidatePath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../resources/safety",
    "clinic-p0-tcm-core-v1.json",
  );
}

describe("clinic P0 TCM core rule pack candidate", () => {
  const pack = createClinicP0TcmCoreRulePack();

  it("is a first-party unsigned candidate and does not reuse the western pin", () => {
    expect(pack.rulePackId).toBe(clinicP0TcmCoreRulePackId);
    expect(pack.rulePackVersion).toBe(clinicP0TcmCoreRulePackVersion);
    expect(pack.license).toBe("FIRST_PARTY_CLINIC_AUTHORED");
    expect(pack.contentHash).toBe(clinicP0TcmCoreV1ContentHash);
    expect(pack.contentHash).not.toBe(
      productionSignedClinicP0CorePin.contentHash,
    );
    expect(clinicP0TcmCoreCandidatePin()).toMatchObject({
      rulePackId: "clinic.p0.tcm-core",
      productionPinned: false,
      contentHash: pack.contentHash,
    });
    expect(pack.eighteenIncompatibleRules).toHaveLength(16);
    expect(pack.nineteenFearRules).toHaveLength(9);
  });

  it("matches the committed JSON snapshot after recomputing the full payload hash", () => {
    const raw = JSON.parse(readFileSync(candidatePath(), "utf8")) as unknown;
    const parsed = parseValidatedTcmSafetyRulePack(raw);
    expect(parsed).toEqual(pack);
    const { contentHash, ...payload } = parsed;
    expect(hashCanonicalJson(payload)).toBe(contentHash);
    expect(loadCandidateClinicP0TcmCoreRulePack().contentHash).toBe(
      clinicP0TcmCoreV1ContentHash,
    );
  });

  it("rejects a forged candidate JSON hash", () => {
    const raw = JSON.parse(readFileSync(candidatePath(), "utf8")) as {
      contentHash: string;
    };
    raw.contentHash = "0".repeat(64);
    expect(() => parseValidatedTcmSafetyRulePack(raw)).toThrow(
      TcmSafetyRulePackIntegrityError,
    );
  });
});
