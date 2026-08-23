import { describe, expect, it } from "vitest";
import { FixedDevelopmentPrincipalResolver } from "./fixed-principal-resolver.js";

describe("FixedDevelopmentPrincipalResolver", () => {
  it("uses only its explicit construction configuration, never request role, scope, or qualification input", async () => {
    const resolver = new FixedDevelopmentPrincipalResolver(
      "dev-doctor-1",
      "tenant-a",
      "clinic-a",
    );

    await expect(
      resolver.resolve({
        headers: {
          "x-clinician-id": "attacker",
          "x-role": "CLINIC_ADMIN",
          "x-clinical-qualification": "PHYSICIAN",
          "x-tenant-id": "tenant-other",
          "x-clinic-id": "clinic-other",
        },
      }),
    ).resolves.toEqual({
      id: "dev-doctor-1",
      authenticationIssuer: "development-fixed",
      authenticationSessionId: "development-fixed:dev-doctor-1",
      roleAssignments: [
        {
          role: "DOCTOR",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          active: true,
        },
      ],
      clinicMemberships: [
        { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
      ],
      clinicalQualifications: [
        {
          type: "PHYSICIAN",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          active: true,
        },
      ],
    });
  });
});
