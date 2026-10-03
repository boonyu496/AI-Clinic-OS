/**
 * Independent review probe for ACI-0285 / VR-028504.
 * Lives only in the detached review worktree. Not part of the candidate.
 */
import { describe, expect, it } from "vitest";
import {
  evaluateAuthorization,
  type AuthenticatedPrincipal,
  type ResourceScope,
} from "./authorization.js";

const scope: ResourceScope = { tenantId: "tenant-review", clinicId: "clinic-review" };
const other: ResourceScope = { tenantId: "tenant-other", clinicId: "clinic-other" };

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  qualified: boolean,
  resource: ResourceScope = scope,
): AuthenticatedPrincipal {
  return {
    id: `probe-${role.toLowerCase()}`,
    roleAssignments: [{ role, ...resource, active: true }],
    clinicMemberships: [{ ...resource, active: true }],
    clinicalQualifications: qualified
      ? [{ type: "PHYSICIAN", ...resource, active: true }]
      : [],
  };
}

const formal = [
  "CLINICAL_NOTE_CONFIRM",
  "FORMAL_PRESCRIPTION_SIGN",
  "ENCOUNTER_COMPLETE",
] as const;

describe("ACI-0285 independent authorization probe", () => {
  for (const role of ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const) {
    it(`allows ${role} to register an encounter without a physician qualification`, () => {
      expect(
        evaluateAuthorization({
          principal: principal(role, false),
          action: "ENCOUNTER_CREATE",
          resourceScope: scope,
        }),
      ).toEqual({ outcome: "ALLOW" });
    });
  }

  it("denies a platform administrator from registering an encounter", () => {
    expect(
      evaluateAuthorization({
        principal: principal("PLATFORM_ADMIN", false),
        action: "ENCOUNTER_CREATE",
        resourceScope: scope,
      }).outcome,
    ).toBe("DENY");
  });

  it("denies encounter registration outside the caller's tenant and clinic", () => {
    expect(
      evaluateAuthorization({
        principal: principal("NURSE", false),
        action: "ENCOUNTER_CREATE",
        resourceScope: other,
      }).outcome,
    ).toBe("DENY");
  });

  for (const action of formal) {
    it(`denies nurse, clinic admin, and unqualified doctor for ${action}`, () => {
      for (const actor of [
        principal("NURSE", false),
        principal("CLINIC_ADMIN", false),
        principal("DOCTOR", false),
        principal("PLATFORM_ADMIN", true),
      ]) {
        expect(
          evaluateAuthorization({
            principal: actor,
            action,
            resourceScope: scope,
          }).outcome,
        ).toBe("DENY");
      }
    });

    it(`allows only a physician doctor for ${action}`, () => {
      expect(
        evaluateAuthorization({
          principal: principal("DOCTOR", true),
          action,
          resourceScope: scope,
        }),
      ).toEqual({ outcome: "ALLOW" });
    });
  }
});
