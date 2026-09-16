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
} from "./clinic-p0-tcm-core-rule-pack.js";
import { productionSignedClinicP0CorePin } from "../../domain/safety-rule-pack-governance.js";
import { tcmSafetyRulePackSchema } from "../../domain/tcm-prescription-safety.js";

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

  it("matches the committed JSON snapshot hash", () => {
    const raw = JSON.parse(readFileSync(candidatePath(), "utf8")) as unknown;
    const parsed = tcmSafetyRulePackSchema.parse(raw);
    expect(parsed.contentHash).toBe(pack.contentHash);
    expect(parsed.rulePackId).toBe("clinic.p0.tcm-core");
    expect(parsed.eighteenIncompatibleRules).toEqual(
      pack.eighteenIncompatibleRules,
    );
  });
});
