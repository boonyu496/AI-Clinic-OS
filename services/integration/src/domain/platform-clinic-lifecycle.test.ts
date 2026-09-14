import { describe, expect, it } from "vitest";
import { nextPlatformClinicStatus } from "./platform-clinic-lifecycle.js";

const verified = {
  medplumOrganizationRef: "Organization/synthetic",
  erpCompanyRef: "SYNTHETIC",
  verifiedAt: "2026-09-14T00:00:00.000Z",
};

describe("platform clinic lifecycle", () => {
  it("requires verified external bindings before activation", () => {
    expect(() =>
      nextPlatformClinicStatus("PENDING_CONFIGURATION", "ACTIVATE", {
        ...verified,
        verifiedAt: null,
      }),
    ).toThrow("CLINIC_EXTERNAL_BINDINGS_UNVERIFIED");
    expect(
      nextPlatformClinicStatus("PENDING_CONFIGURATION", "ACTIVATE", verified),
    ).toBe("ACTIVE");
  });

  it("allows only reversible active suspension", () => {
    expect(nextPlatformClinicStatus("ACTIVE", "SUSPEND", verified)).toBe(
      "SUSPENDED",
    );
    expect(nextPlatformClinicStatus("SUSPENDED", "RESTORE", verified)).toBe(
      "ACTIVE",
    );
    expect(() =>
      nextPlatformClinicStatus("PENDING_CONFIGURATION", "SUSPEND", verified),
    ).toThrow("CLINIC_LIFECYCLE_TRANSITION_INVALID");
  });
});
