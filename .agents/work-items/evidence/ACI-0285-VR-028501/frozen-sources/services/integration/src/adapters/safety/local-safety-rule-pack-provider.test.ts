import { describe, expect, it } from "vitest";
import { LocalSafetyRulePackProvider } from "./local-safety-rule-pack-provider.js";
import {
  createEmptyClinicRulePack,
  createSyntheticTestRulePack,
} from "./safety-rule-packs.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

describe("local safety rule pack provider", () => {
  it("defaults to an empty first-party pack that is not a commercial knowledge source", async () => {
    const provider = new LocalSafetyRulePackProvider();
    const pack = await provider.getActivePack(scope);
    expect(pack).toEqual(createEmptyClinicRulePack());
    expect(pack.license).toBe("FIRST_PARTY_CLINIC_AUTHORED");
    expect(
      Object.values(pack.coverage).every((state) => state === "NOT_COVERED"),
    ).toBe(true);
  });

  it("labels the synthetic fixture as test-only", () => {
    const pack = createSyntheticTestRulePack();
    expect(pack.license).toBe("SYNTHETIC_TEST_ONLY");
    expect(pack.rulePackId).toContain("synthetic");
  });
});
