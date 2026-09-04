import { describe, expect, it } from "vitest";
import {
  authorizationActionCatalog,
  authorizationActions,
} from "./authorization-actions.js";
import {
  evaluateAuthorization,
  type AuthenticatedPrincipal,
  type ResourceScope,
} from "./authorization.js";
import { DefaultAuthorizationService } from "./default-authorization-service.js";

const tenantClinicScope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const protectedScope: ResourceScope = {
  ...tenantClinicScope,
  patientId: "patient-a",
  encounterId: "encounter-a",
};

function qualifiedDoctor(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  return {
    principalId: "principal-a",
    roleAssignments: [
      {
        role: "DOCTOR",
        ...tenantClinicScope,
        active: true,
        patientIds: ["patient-a"],
        encounterIds: ["encounter-a"],
      },
    ],
    clinicMemberships: [{ ...tenantClinicScope, active: true }],
    clinicalQualifications: [
      { type: "PHYSICIAN", ...tenantClinicScope, active: true },
    ],
    ...overrides,
  };
}

describe("authorization action catalog", () => {
  it("is the sole complete registration source for current protected actions", () => {
    expect(authorizationActions).toEqual([
      "DOCTOR_WORKSPACE_READ",
      "CLINICAL_NOTE_DRAFT_READ",
      "CLINICAL_NOTE_DRAFT_WRITE",
      "PATIENT_SEARCH",
      "PATIENT_CREATE",
      "ENCOUNTER_CREATE",
    ]);
    expect(Object.keys(authorizationActionCatalog)).toEqual(
      authorizationActions,
    );
  });

  it("keeps professional qualification separate from business role", () => {
    expect(
      authorizationActionCatalog.DOCTOR_WORKSPACE_READ.requiredQualification,
    ).toBe("PHYSICIAN");
    expect(authorizationActionCatalog.PATIENT_CREATE.requiredQualification).toBeNull();
    expect(authorizationActionCatalog.PATIENT_CREATE.allowedRoles).toEqual([
      "DOCTOR",
      "NURSE",
      "CLINIC_ADMIN",
    ]);
  });
});

describe("evaluateAuthorization", () => {
  it("allows a qualified doctor only for an exact tenant, clinic, patient, and encounter scope", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor(),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "ALLOW" });
  });

  it("denies an unknown action by default", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor(),
        action: "FORMAL_PRESCRIPTION_SIGN",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ACTION_NOT_SUPPORTED" });
  });

  it("denies an inactive role", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "DOCTOR",
              ...tenantClinicScope,
              active: false,
              patientIds: ["patient-a"],
              encounterIds: ["encounter-a"],
            },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("denies a doctor role without the required physician qualification", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({ clinicalQualifications: [] }),
        action: "CLINICAL_NOTE_DRAFT_WRITE",
        resourceScope: protectedScope,
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("denies a tenant mismatch", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "DOCTOR",
              tenantId: "tenant-b",
              clinicId: "clinic-a",
              active: true,
              patientIds: ["patient-a"],
              encounterIds: ["encounter-a"],
            },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("denies a clinic mismatch", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "DOCTOR",
              tenantId: "tenant-a",
              clinicId: "clinic-b",
              active: true,
              patientIds: ["patient-a"],
              encounterIds: ["encounter-a"],
            },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("denies a patient mismatch", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "DOCTOR",
              ...tenantClinicScope,
              active: true,
              patientIds: ["patient-b"],
              encounterIds: ["encounter-a"],
            },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: { ...tenantClinicScope, patientId: "patient-a" },
      }),
    ).toEqual({ outcome: "DENY", reason: "PATIENT_SCOPE_REQUIRED" });
  });

  it("denies an encounter mismatch", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "DOCTOR",
              ...tenantClinicScope,
              active: true,
              patientIds: ["patient-a"],
              encounterIds: ["encounter-b"],
            },
          ],
        }),
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: { ...tenantClinicScope, encounterId: "encounter-a" },
      }),
    ).toEqual({ outcome: "DENY", reason: "ENCOUNTER_SCOPE_REQUIRED" });
  });

  it("keeps a qualified nurse out of physician-only actions", () => {
    expect(
      evaluateAuthorization({
        principal: qualifiedDoctor({
          roleAssignments: [
            {
              role: "NURSE",
              ...tenantClinicScope,
              active: true,
              patientIds: ["patient-a"],
              encounterIds: ["encounter-a"],
            },
          ],
        }),
        action: "CLINICAL_NOTE_DRAFT_READ",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("allows patient workflow roles without falsely requiring physician qualification", () => {
    for (const role of ["DOCTOR", "NURSE", "CLINIC_ADMIN"] as const) {
      expect(
        evaluateAuthorization({
          principal: qualifiedDoctor({
            roleAssignments: [
              {
                role,
                ...tenantClinicScope,
                active: true,
                patientIds: ["patient-a"],
              },
            ],
            clinicalQualifications: [],
          }),
          action: "PATIENT_SEARCH",
          resourceScope: { ...tenantClinicScope, patientId: "patient-a" },
        }),
      ).toEqual({ outcome: "ALLOW" });
    }
  });

  it("exposes the same decision through the default authorization service", () => {
    const service = new DefaultAuthorizationService();

    expect(
      service.authorize({
        principal: qualifiedDoctor(),
        action: "CLINICAL_NOTE_DRAFT_WRITE",
        resourceScope: protectedScope,
      }),
    ).toEqual({ outcome: "ALLOW" });
  });
});
