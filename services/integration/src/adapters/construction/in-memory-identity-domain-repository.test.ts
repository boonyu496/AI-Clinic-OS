import { describe, expect, it } from "vitest";
import { InMemoryIdentityDomainRepository } from "./in-memory-identity-domain-repository.js";
import {
  syntheticClinicMembership,
  syntheticIdentityClock,
  syntheticIdentityDomainSnapshot,
  syntheticQualificationProjection,
  syntheticRoleAssignment,
  syntheticUser,
} from "../../testing/synthetic-identity-fixtures.js";

describe("InMemoryIdentityDomainRepository", () => {
  it("finds an active synthetic User only by exact issuer-subject pair", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      syntheticIdentityDomainSnapshot(),
    ]);

    await expect(
      repository.findUserByVerifiedIdentity({
        issuer: "https://synthetic-idp.example.test",
        subject: "synthetic-subject-1",
      }),
    ).resolves.toMatchObject({
      userId: "synthetic-user-1",
      identityVersion: 1,
    });
    await expect(
      repository.findUserByVerifiedIdentity({
        issuer: "https://synthetic-idp.example.test",
        subject: "synthetic-subject-other",
      }),
    ).resolves.toBeUndefined();
  });

  it("enforces exact tenant and clinic scope at the repository boundary", async () => {
    const otherMembership = syntheticClinicMembership({
      membershipId: "synthetic-membership-2",
      tenantId: "synthetic-tenant-b",
      clinicId: "synthetic-clinic-b",
    });
    const repository = new InMemoryIdentityDomainRepository([
      syntheticIdentityDomainSnapshot({
        clinicMemberships: [syntheticClinicMembership(), otherMembership],
        roleAssignments: [
          syntheticRoleAssignment(),
          syntheticRoleAssignment({
            roleAssignmentId: "synthetic-role-assignment-2",
            membershipId: "synthetic-membership-2",
            tenantId: "synthetic-tenant-b",
            clinicId: "synthetic-clinic-b",
            role: "NURSE",
          }),
          syntheticRoleAssignment({
            roleAssignmentId: "synthetic-role-assignment-cross-scope",
            membershipId: "synthetic-membership-1",
            tenantId: "synthetic-tenant-b",
            clinicId: "synthetic-clinic-b",
            role: "CLINIC_ADMIN",
          }),
        ],
      }),
    ]);

    await expect(
      repository.findClinicMemberships({
        userId: "synthetic-user-1",
        scope: {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
        },
        at: syntheticIdentityClock,
      }),
    ).resolves.toHaveLength(1);
    await expect(
      repository.findClinicMemberships({
        userId: "synthetic-user-1",
        scope: {
          tenantId: "synthetic-tenant-b",
          clinicId: "synthetic-clinic-b",
        },
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject([
      {
        membershipId: "synthetic-membership-2",
        tenantId: "synthetic-tenant-b",
      },
    ]);

    await expect(
      repository.findRoleAssignments({
        membershipId: "synthetic-membership-1",
        scope: {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
        },
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject([{ role: "DOCTOR" }]);
    await expect(
      repository.findRoleAssignments({
        membershipId: "synthetic-membership-1",
        scope: {
          tenantId: "synthetic-tenant-b",
          clinicId: "synthetic-clinic-b",
        },
        at: syntheticIdentityClock,
      }),
    ).resolves.toEqual([]);
  });

  it("filters inactive, expired, and future-dated records before returning them", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      syntheticIdentityDomainSnapshot({
        clinicMemberships: [
          syntheticClinicMembership(),
          syntheticClinicMembership({
            membershipId: "synthetic-membership-revoked",
            status: "REVOKED",
          }),
        ],
        roleAssignments: [
          syntheticRoleAssignment(),
          syntheticRoleAssignment({
            roleAssignmentId: "synthetic-role-assignment-revoked",
            status: "REVOKED",
          }),
          syntheticRoleAssignment({
            roleAssignmentId: "synthetic-role-assignment-future",
            effectiveFrom: new Date("2026-08-22T00:00:00.000Z"),
          }),
        ],
        qualificationProjections: [
          syntheticQualificationProjection(),
          syntheticQualificationProjection({
            qualificationId: "synthetic-qualification-expired",
            effectiveUntil: syntheticIdentityClock,
          }),
          syntheticQualificationProjection({
            qualificationId: "synthetic-qualification-future",
            effectiveFrom: new Date("2026-08-22T00:00:00.000Z"),
          }),
        ],
      }),
    ]);

    await expect(
      repository.findClinicMemberships({
        userId: "synthetic-user-1",
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject([{ membershipId: "synthetic-membership-1" }]);
    await expect(
      repository.findRoleAssignments({
        membershipId: "synthetic-membership-1",
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject([
      { roleAssignmentId: "synthetic-role-assignment-1" },
    ]);
    await expect(
      repository.findQualificationProjections({
        membershipId: "synthetic-membership-1",
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject([
      { qualificationId: "synthetic-qualification-1" },
    ]);
  });

  it("preserves independent versions without merging records", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      syntheticIdentityDomainSnapshot({
        user: syntheticUser({ identityVersion: 7 }),
        clinicMemberships: [
          syntheticClinicMembership({ membershipVersion: 11 }),
        ],
        roleAssignments: [syntheticRoleAssignment({ assignmentVersion: 13 })],
        qualificationProjections: [
          syntheticQualificationProjection({ qualificationVersion: 17 }),
        ],
      }),
    ]);

    await expect(
      repository.findByVerifiedIdentity({
        issuer: "https://synthetic-idp.example.test",
        subject: "synthetic-subject-1",
        at: syntheticIdentityClock,
      }),
    ).resolves.toMatchObject({
      user: { identityVersion: 7 },
      clinicMemberships: [{ membershipVersion: 11 }],
      roleAssignments: [{ assignmentVersion: 13 }],
      qualificationProjections: [{ qualificationVersion: 17 }],
    });
  });

  it("returns copies so synthetic callers cannot mutate stored authorization attributes", async () => {
    const repository = new InMemoryIdentityDomainRepository([
      syntheticIdentityDomainSnapshot(),
    ]);

    const first = await repository.findByVerifiedIdentity({
      issuer: "https://synthetic-idp.example.test",
      subject: "synthetic-subject-1",
      at: syntheticIdentityClock,
    });
    const firstAssignment = first?.roleAssignments[0];
    if (firstAssignment) {
      firstAssignment.status = "REVOKED";
    }
    const firstMembership = first?.clinicMemberships[0];
    if (firstMembership?.effectiveFrom) {
      firstMembership.effectiveFrom.setUTCFullYear(2030);
    }

    const second = await repository.findByVerifiedIdentity({
      issuer: "https://synthetic-idp.example.test",
      subject: "synthetic-subject-1",
      at: syntheticIdentityClock,
    });

    expect(second?.roleAssignments[0]).toMatchObject({ status: "ACTIVE" });
    expect(second?.clinicMemberships[0].effectiveFrom).toEqual(
      new Date("2026-08-20T00:00:00.000Z"),
    );
  });

  it("rejects duplicate synthetic issuer-subject pairs and record identifiers", () => {
    expect(
      () =>
        new InMemoryIdentityDomainRepository([
          syntheticIdentityDomainSnapshot(),
          syntheticIdentityDomainSnapshot({ user: syntheticUser() }),
        ]),
    ).toThrow("unique issuer-subject pairs");

    expect(
      () =>
        new InMemoryIdentityDomainRepository([
          syntheticIdentityDomainSnapshot({
            clinicMemberships: [
              syntheticClinicMembership(),
              syntheticClinicMembership(),
            ],
          }),
        ]),
    ).toThrow("unique membership IDs");
  });
});
