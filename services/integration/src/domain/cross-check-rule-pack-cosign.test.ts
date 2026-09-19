import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { clinicP0CoreV1ContentHash } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import {
  clinicP0CrossCheckCandidatePin,
  createClinicP0CrossCheckRulePack,
} from "../adapters/safety/clinic-p0-cross-check-rule-pack.js";
import { productionSignedClinicP0CorePin } from "./safety-rule-pack-governance.js";
import {
  crossCheckProductionEnablement,
  crossCheckRulePackCoSignStatus,
  unsignedCrossCheckSafetyIdentity,
} from "./cross-check-rule-pack-cosign.js";

function westernPackPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../resources/safety",
    "clinic-p0-core-v1.json",
  );
}

function crossCheckPackPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../resources/safety",
    "clinic-p0-cross-check-v1.json",
  );
}

describe("cross-check rule pack co-sign remain closed", () => {
  it("keeps production pinned false even when a software flag claims otherwise", () => {
    expect(crossCheckRulePackCoSignStatus).toBe("BLOCKED");
    expect(
      crossCheckProductionEnablement({
        softwareFlag: true,
        unsignedEnginePass: true,
      }),
    ).toEqual({
      signed: false,
      productionPinned: false,
      coSignStatus: "BLOCKED",
      hasPairwiseCoverage: false,
    });
    expect(clinicP0CrossCheckCandidatePin().productionPinned).toBe(false);
    expect(clinicP0CrossCheckCandidatePin().hasPairwiseCoverage).toBe(false);
    expect(unsignedCrossCheckSafetyIdentity().signed).toBe(false);
  });

  it("does not rewrite the signed western clinic.p0.core v1 pin", () => {
    const raw = JSON.parse(readFileSync(westernPackPath(), "utf8")) as {
      contentHash: string;
      rulePackId: string;
    };
    expect(raw.rulePackId).toBe("clinic.p0.core");
    expect(raw.contentHash).toBe(clinicP0CoreV1ContentHash);
    expect(raw.contentHash).toBe(productionSignedClinicP0CorePin.contentHash);
    expect(clinicP0CrossCheckCandidatePin().contentHash).not.toBe(
      productionSignedClinicP0CorePin.contentHash,
    );
  });

  it("snapshots an empty unsigned pairwise pack that cannot pin production", () => {
    const pack = createClinicP0CrossCheckRulePack();
    const raw = JSON.parse(readFileSync(crossCheckPackPath(), "utf8")) as {
      pairwiseRules: unknown[];
      signed: boolean;
      productionPinned: boolean;
      contentHash: string;
      coverage: { CROSS_FORMULARY_MIX: string };
    };
    expect(pack.pairwiseRules).toEqual([]);
    expect(pack.signed).toBe(false);
    expect(pack.productionPinned).toBe(false);
    expect(raw.pairwiseRules).toEqual([]);
    expect(raw.signed).toBe(false);
    expect(raw.productionPinned).toBe(false);
    expect(raw.coverage.CROSS_FORMULARY_MIX).toBe("NOT_COVERED");
    expect(raw.contentHash).toBe(pack.contentHash);
  });
});
