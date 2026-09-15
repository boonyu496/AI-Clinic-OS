import { describe, expect, it } from "vitest";
import {
  canRecordPlatformClinicBindings,
  canVerifyPlatformClinicBindings,
  nextPlatformClinicStatus,
} from "./platform-clinic-lifecycle.js";

const verified = {
  medplumOrganizationRef: "Organization/synthetic",
  erpCompanyRef: "SYNTHETIC",
  verifiedAt: "2026-09-14T00:00:00.000Z",
  provenance: "PLATFORM_VERIFIED" as const,
};

describe("platform clinic lifecycle", () => {
  it("lets an active legacy clinic record and verify bindings without deactivating", () => {
    const legacy = {
      medplumOrganizationRef: "legacy:unverified:medplum:clinic-local",
      erpCompanyRef: "legacy:unverified:erp:clinic-local",
      verifiedAt: null,
      provenance: "LEGACY_UNVERIFIED" as const,
    };
    expect(
      canRecordPlatformClinicBindings({
        status: "ACTIVE",
        binding: legacy,
      }),
    ).toBe(true);
    expect(
      canVerifyPlatformClinicBindings({
        status: "ACTIVE",
        binding: legacy,
      }),
    ).toBe(true);
    expect(
      canRecordPlatformClinicBindings({
        status: "ACTIVE",
        binding: verified,
      }),
    ).toBe(false);
    expect(
      canVerifyPlatformClinicBindings({
        status: "SUSPENDED",
        binding: legacy,
      }),
    ).toBe(false);
  });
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
