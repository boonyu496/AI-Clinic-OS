import { describe, expect, it } from "vitest";
import { NHC_ICD10_CLINICAL_SYSTEM } from "./diagnosis-catalog";

describe("diagnosis catalog constants", () => {
  it("uses the first-party NHC clinical edition coding system", () => {
    expect(NHC_ICD10_CLINICAL_SYSTEM).toBe(
      "urn:ai-clinic:nhc-icd10-clinical:2.0",
    );
  });
});
