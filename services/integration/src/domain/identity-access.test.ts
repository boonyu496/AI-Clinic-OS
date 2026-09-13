import { describe, expect, it } from "vitest";
import {
  evaluateClinicOnboarding,
  evaluateCredentialRotation,
  evaluateQualificationActivation,
  expectedQualificationForRole,
  verifyQualification,
} from "./identity-access.js";
import {
  syntheticClinicMembership,
  syntheticIdentityDomainSnapshot,
  syntheticQualificationProjection,
  syntheticRoleAssignment,
  syntheticUser,
} from "../testing/synthetic-identity-fixtures.js";

const at = new Date("2026-08-21T00:00:00.000Z");
const scope = {
  tenantId: "synthetic-tenant-a",
  clinicId: "synthetic-clinic-a",
};

const physicianStaff = {
  issuer: "https://dex.clinic.example/dex",
  subject: "principal-clinic-lead-01",
  role: "DOCTOR" as const,
  practitionerReference: "PractitionerRole/principal-clinic-lead-01",
};

describe("verifyQualification", () => {
  it("verifies an in-scope active physician projection", () => {
    expect(
      verifyQualification({
        snapshot: syntheticIdentityDomainSnapshot(),
        scope,
        required: "PHYSICIAN",
        at,
      }),
    ).toEqual({ outcome: "VERIFIED", type: "PHYSICIAN" });
  });

  it("rejects a doctor role without a reviewed qualification", () => {
    expect(
      verifyQualification({
        snapshot: syntheticIdentityDomainSnapshot({
          qualificationProjections: [],
        }),
        scope,
        required: "PHYSICIAN",
        at,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "QUALIFICATION_MISSING" });
  });

  it("rejects a pending or blank practitioner reference", () => {
    expect(
      verifyQualification({
        snapshot: syntheticIdentityDomainSnapshot({
          qualificationProjections: [
            syntheticQualificationProjection({ status: "PENDING" }),
          ],
        }),
        scope,
        required: "PHYSICIAN",
        at,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "QUALIFICATION_INACTIVE" });
  });

  it("rejects cross-clinic qualifications", () => {
    expect(
      verifyQualification({
        snapshot: syntheticIdentityDomainSnapshot({
          clinicMemberships: [
            syntheticClinicMembership({ clinicId: "other-clinic" }),
          ],
          roleAssignments: [
            syntheticRoleAssignment({ clinicId: "other-clinic" }),
          ],
          qualificationProjections: [
            syntheticQualificationProjection({ clinicId: "other-clinic" }),
          ],
        }),
        scope,
        required: "PHYSICIAN",
        at,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "MEMBERSHIP_INACTIVE" });
  });

  it("rejects an inactive user even if a qualification row exists", () => {
    expect(
      verifyQualification({
        snapshot: syntheticIdentityDomainSnapshot({
          user: syntheticUser({ status: "SUSPENDED" }),
        }),
        scope,
        required: "PHYSICIAN",
        at,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "USER_INACTIVE" });
  });
});

describe("evaluateClinicOnboarding", () => {
  it("accepts D-01 SOLO: one physician, concurrent clinic admin", () => {
    const result = evaluateClinicOnboarding({
      tenantId: "tenant-local",
      clinicId: "clinic-local",
      clinicAlreadyOnboarded: false,
      staff: [physicianStaff],
    });
    expect(result).toMatchObject({
      outcome: "ACCEPTABLE",
      plan: { grantClinicAdminToPhysician: true },
    });
    expect(expectedQualificationForRole("DOCTOR")).toBe("PHYSICIAN");
  });

  it("accepts an optional nurse with a registered-nurse qualification binding", () => {
    const result = evaluateClinicOnboarding({
      tenantId: "tenant-local",
      clinicId: "clinic-local",
      clinicAlreadyOnboarded: false,
      staff: [
        physicianStaff,
        {
          issuer: "https://dex.clinic.example/dex",
          subject: "nurse-01",
          role: "NURSE",
          practitionerReference: "PractitionerRole/nurse-01",
        },
      ],
    });
    expect(result.outcome).toBe("ACCEPTABLE");
    expect(expectedQualificationForRole("NURSE")).toBe("REGISTERED_NURSE");
  });

  it("rejects a clinic without a physician", () => {
    expect(
      evaluateClinicOnboarding({
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        clinicAlreadyOnboarded: false,
        staff: [
          {
            issuer: "https://dex.clinic.example/dex",
            subject: "nurse-01",
            role: "NURSE",
            practitionerReference: "PractitionerRole/nurse-01",
          },
        ],
      }),
    ).toEqual({ outcome: "REJECTED", reason: "PHYSICIAN_REQUIRED" });
  });

  it("rejects phone numbers, names, or Practitioner ids as identity anchors", () => {
    expect(
      evaluateClinicOnboarding({
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        clinicAlreadyOnboarded: false,
        staff: [
          {
            ...physicianStaff,
            subject: "13800138000",
          },
        ],
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "NAME_OR_PHONE_USED_AS_IDENTITY",
    });
    expect(
      evaluateClinicOnboarding({
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        clinicAlreadyOnboarded: false,
        staff: [
          {
            ...physicianStaff,
            practitionerReference: "Practitioner/张三",
          },
        ],
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "PRACTITIONER_REFERENCE_INVALID",
    });
  });

  it("rejects a second onboard of the same clinic", () => {
    expect(
      evaluateClinicOnboarding({
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        clinicAlreadyOnboarded: true,
        staff: [physicianStaff],
      }),
    ).toEqual({ outcome: "REJECTED", reason: "CLINIC_ALREADY_ONBOARDED" });
  });
});

describe("evaluateQualificationActivation", () => {
  it("lets an existing physician activate another doctor", () => {
    expect(
      evaluateQualificationActivation({
        actorRoles: ["DOCTOR", "CLINIC_ADMIN"],
        actorHasPhysician: true,
        targetRole: "DOCTOR",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/doctor-2",
        alreadyActive: false,
      }),
    ).toEqual({
      outcome: "ACCEPTABLE",
      type: "PHYSICIAN",
      practitionerReference: "PractitionerRole/doctor-2",
    });
  });

  it("forbids conferring physician qualification on a nurse", () => {
    expect(
      evaluateQualificationActivation({
        actorRoles: ["DOCTOR"],
        actorHasPhysician: true,
        targetRole: "NURSE",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/nurse-01",
        alreadyActive: false,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "NURSE_PHYSICIAN_FORBIDDEN" });
  });

  it("forbids a nurse or unqualified admin from activating a physician", () => {
    expect(
      evaluateQualificationActivation({
        actorRoles: ["NURSE"],
        actorHasPhysician: false,
        targetRole: "DOCTOR",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/doctor-2",
        alreadyActive: false,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "PHYSICIAN_ACTOR_REQUIRED" });
    expect(
      evaluateQualificationActivation({
        actorRoles: ["CLINIC_ADMIN"],
        actorHasPhysician: false,
        targetRole: "DOCTOR",
        requestedType: "PHYSICIAN",
        practitionerReference: "PractitionerRole/doctor-2",
        alreadyActive: false,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "PHYSICIAN_ACTOR_REQUIRED" });
  });
});

describe("evaluateCredentialRotation", () => {
  it("accepts a monotonic version bump without secret material", () => {
    expect(
      evaluateCredentialRotation({
        kind: "MFA_ENCRYPTION_KEY",
        currentVersion: 1,
        nextVersion: 2,
      }),
    ).toEqual({
      outcome: "ACCEPTABLE",
      kind: "MFA_ENCRYPTION_KEY",
      nextVersion: 2,
    });
  });

  it("rejects skipped versions and unknown kinds", () => {
    expect(
      evaluateCredentialRotation({
        kind: "MFA_ENCRYPTION_KEY",
        currentVersion: 1,
        nextVersion: 3,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "VERSION_NOT_MONOTONIC" });
    expect(
      evaluateCredentialRotation({
        kind: "SMS_OTP",
        currentVersion: 0,
        nextVersion: 1,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "UNKNOWN_KIND" });
  });
});
