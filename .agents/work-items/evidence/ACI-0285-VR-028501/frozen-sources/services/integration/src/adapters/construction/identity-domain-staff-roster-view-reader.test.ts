import { describe, expect, it } from "vitest";
import { InMemoryIdentityDomainRepository } from "./in-memory-identity-domain-repository.js";
import { IdentityDomainStaffRosterViewReader } from "./identity-domain-staff-roster-view-reader.js";

const now = new Date("2026-08-24T00:00:00.000Z");

function snapshot(input: {
  userId: string;
  displayName?: string;
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN";
  tenantId?: string;
  clinicId?: string;
  physician?: boolean;
}) {
  const tenantId = input.tenantId ?? "tenant-a";
  const clinicId = input.clinicId ?? "clinic-a";
  const membershipId = `membership-${input.userId}`;

  return {
    user: {
      userId: input.userId,
      issuer: "synthetic-issuer",
      subject: `subject-${input.userId}`,
      ...(input.displayName ? { displayName: input.displayName } : {}),
      status: "ACTIVE" as const,
      identityVersion: 1,
    },
    clinicMemberships: [
      {
        membershipId,
        userId: input.userId,
        tenantId,
        clinicId,
        status: "ACTIVE" as const,
        membershipVersion: 1,
      },
    ],
    roleAssignments: [
      {
        roleAssignmentId: `role-${input.userId}`,
        membershipId,
        tenantId,
        clinicId,
        role: input.role,
        status: "ACTIVE" as const,
        assignmentVersion: 1,
      },
    ],
    qualificationProjections: input.physician
      ? [
          {
            qualificationId: `qualification-${input.userId}`,
            membershipId,
            tenantId,
            clinicId,
            type: "PHYSICIAN" as const,
            status: "ACTIVE" as const,
            qualificationVersion: 1,
            practitionerReference: `Practitioner/${input.userId}`,
          },
        ]
      : [],
  };
}

describe("IdentityDomainStaffRosterViewReader", () => {
  it("aggregates only active doctor and nurse projections in the requested clinic", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      snapshot({
        userId: "doctor-1",
        displayName: "张医生",
        role: "DOCTOR",
        physician: true,
      }),
      snapshot({
        userId: "nurse-1",
        displayName: "李护士",
        role: "NURSE",
      }),
      snapshot({
        userId: "admin-1",
        displayName: "王管理员",
        role: "CLINIC_ADMIN",
      }),
      snapshot({
        userId: "doctor-other-clinic",
        displayName: "跨诊所医生",
        role: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-b",
        physician: true,
      }),
    ]);
    const reader = new IdentityDomainStaffRosterViewReader(
      repository,
      () => now,
    );

    const result = await reader.read({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
    });

    expect(result).toEqual({
      state: "available",
      staff: [
        {
          membershipId: "membership-nurse-1",
          displayName: "李护士",
          roles: ["NURSE"],
          qualificationSummary: "not-confirmed",
          status: "active",
        },
        {
          membershipId: "membership-doctor-1",
          displayName: "张医生",
          roles: ["DOCTOR"],
          qualificationSummary: "physician-confirmed",
          status: "active",
        },
      ],
      asOf: "2026-08-24T00:00:00.000Z",
    });
  });

  it("returns an explicit empty roster when the scoped projections contain no doctor or nurse", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      snapshot({
        userId: "admin-1",
        displayName: "王管理员",
        role: "CLINIC_ADMIN",
      }),
    ]);
    const reader = new IdentityDomainStaffRosterViewReader(
      repository,
      () => now,
    );

    await expect(
      reader.read({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).resolves.toEqual({
      state: "empty",
      staff: [],
      asOf: "2026-08-24T00:00:00.000Z",
    });
  });
});
