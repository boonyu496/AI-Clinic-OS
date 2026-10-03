import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clinicP0CoreV1ContentHash } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { clinicP0TcmCoreCandidatePin } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { productionSignedClinicP0CorePin } from "./safety-rule-pack-governance.js";
import { l4OutcomeForTcm } from "./medication-candidates.js";
import {
  tcmProductionEnablement,
  tcmRulePackCoSignStatus,
} from "./tcm-rule-pack-cosign.js";

function westernPackPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../resources/safety",
    "clinic-p0-core-v1.json",
  );
}

describe("TCM rule pack co-sign remain closed", () => {
  it("keeps production pinned false even when a software flag claims otherwise", () => {
    expect(tcmRulePackCoSignStatus).toBe("BLOCKED");
    expect(
      tcmProductionEnablement({
        softwareFlag: true,
        unsignedEnginePass: true,
      }),
    ).toEqual({
      signed: false,
      productionPinned: false,
      coSignStatus: "BLOCKED",
    });
    expect(clinicP0TcmCoreCandidatePin().productionPinned).toBe(false);
    expect(l4OutcomeForTcm("PASS").l4SafetyPassed).toBe(false);
  });

  it("does not rewrite the signed western clinic.p0.core v1 pin", () => {
    const raw = JSON.parse(readFileSync(westernPackPath(), "utf8")) as {
      contentHash: string;
      rulePackId: string;
    };
    expect(raw.rulePackId).toBe("clinic.p0.core");
    expect(raw.contentHash).toBe(clinicP0CoreV1ContentHash);
    expect(raw.contentHash).toBe(productionSignedClinicP0CorePin.contentHash);
    expect(clinicP0TcmCoreCandidatePin().contentHash).not.toBe(
      productionSignedClinicP0CorePin.contentHash,
    );
  });
});
