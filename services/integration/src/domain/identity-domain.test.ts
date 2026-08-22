import { describe, expect, it } from "vitest";
import {
  hasExactScope,
  isActiveMembership,
  isActiveQualificationProjection,
  isActiveRoleAssignment,
  isActiveUser,
  isEffectiveAt,
} from "./identity-domain.js";
import {
  syntheticClinicMembership,
  syntheticQualificationProjection,
  syntheticRoleAssignment,
  syntheticUser,
} from "../testing/synthetic-identity-fixtures.js";

const now = new Date("2026-08-21T00:00:00.000Z");

describe("identity domain lifecycle contracts", () => {
  it("accepts only active Users", () => {
    expect(isActiveUser(syntheticUser())).toBe(true);
    expect(isActiveUser(syntheticUser({ status: "PENDING" }))).toBe(false);
    expect(isActiveUser(syntheticUser({ status: "SUSPENDED" }))).toBe(false);
    expect(isActiveUser(syntheticUser({ status: "DEACTIVATED" }))).toBe(false);
  });

  it("treats effective-until as an exclusive endpoint", () => {
    expect(
      isEffectiveAt(
        {
          effectiveFrom: new Date("2026-08-20T00:00:00.000Z"),
          effectiveUntil: now,
        },
        now,
      ),
    ).toBe(false);
    expect(
      isEffectiveAt(
        { effectiveFrom: new Date("2026-08-22T00:00:00.000Z") },
        now,
      ),
    ).toBe(false);
    expect(isEffectiveAt({}, now)).toBe(true);
  });

  it("requires active status and an effective window for membership and roles", () => {
    expect(isActiveMembership(syntheticClinicMembership(), now)).toBe(true);
    expect(
      isActiveMembership(syntheticClinicMembership({ status: "REVOKED" }), now),
    ).toBe(false);
    expect(isActiveRoleAssignment(syntheticRoleAssignment(), now)).toBe(true);
    expect(
      isActiveRoleAssignment(
        syntheticRoleAssignment({ effectiveUntil: now }),
        now,
      ),
    ).toBe(false);
  });

  it("requires a reviewed practitioner reference for a qualification projection", () => {
    expect(
      isActiveQualificationProjection(syntheticQualificationProjection(), now),
    ).toBe(true);
    expect(
      isActiveQualificationProjection(
        syntheticQualificationProjection({ practitionerReference: "  " }),
        now,
      ),
    ).toBe(false);
    expect(
      isActiveQualificationProjection(
        syntheticQualificationProjection({ status: "SUSPENDED" }),
        now,
      ),
    ).toBe(false);
  });

  it("requires exact tenant and clinic scope matches", () => {
    expect(
      hasExactScope(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        { tenantId: "tenant-a", clinicId: "clinic-a" },
      ),
    ).toBe(true);
    expect(
      hasExactScope(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        { tenantId: "tenant-a", clinicId: "clinic-b" },
      ),
    ).toBe(false);
  });
});
