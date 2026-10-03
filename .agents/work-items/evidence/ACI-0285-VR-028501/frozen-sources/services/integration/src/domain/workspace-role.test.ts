import { describe, expect, it } from "vitest";
import type { AuthenticatedPrincipal, ResourceScope } from "./authorization.js";
import { resolveClinicWorkspaceRole } from "./workspace-role.js";

const scope: ResourceScope = { tenantId: "tenant-a", clinicId: "clinic-a" };

function principal(
  roles: AuthenticatedPrincipal["roleAssignments"],
): AuthenticatedPrincipal {
  return {
    id: "staff-1",
    roleAssignments: roles,
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

describe("resolveClinicWorkspaceRole", () => {
  it("returns the matching clinic-scoped role", () => {
    expect(
      resolveClinicWorkspaceRole(
        principal([{ role: "NURSE", ...scope, active: true }]),
        scope,
      ),
    ).toBe("NURSE");
  });

  it("prefers DOCTOR for a SOLO clinician who also holds CLINIC_ADMIN", () => {
    expect(
      resolveClinicWorkspaceRole(
        principal([
          { role: "CLINIC_ADMIN", ...scope, active: true },
          { role: "DOCTOR", ...scope, active: true },
        ]),
        scope,
      ),
    ).toBe("DOCTOR");
  });

  it("ignores inactive or cross-clinic assignments and does not default to DOCTOR", () => {
    expect(
      resolveClinicWorkspaceRole(
        principal([
          { role: "DOCTOR", ...scope, active: false },
          {
            role: "NURSE",
            tenantId: "tenant-a",
            clinicId: "clinic-b",
            active: true,
          },
        ]),
        scope,
      ),
    ).toBeNull();
  });
});
