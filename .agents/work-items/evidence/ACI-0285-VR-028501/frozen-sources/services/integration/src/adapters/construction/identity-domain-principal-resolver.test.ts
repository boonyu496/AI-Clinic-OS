import { describe, expect, it } from "vitest";
import { evaluateAuthorization } from "../../domain/authorization.js";
import { IdentityDomainPrincipalResolver } from "./identity-domain-principal-resolver.js";
import { InMemoryIdentityDomainRepository } from "./in-memory-identity-domain-repository.js";
import {
  syntheticClinicMembership,
  syntheticIdentityClock,
  syntheticIdentityDomainSnapshot,
  syntheticQualificationProjection,
  syntheticRoleAssignment,
  syntheticVerifiedIdentity,
  SyntheticVerifiedIdentityResolver,
} from "../../testing/synthetic-identity-fixtures.js";

function resolverFor(
  snapshot = syntheticIdentityDomainSnapshot(),
  identity = syntheticVerifiedIdentity(),
): IdentityDomainPrincipalResolver {
  return new IdentityDomainPrincipalResolver(
    new SyntheticVerifiedIdentityResolver(identity),
    new InMemoryIdentityDomainRepository([snapshot]),
    () => new Date(syntheticIdentityClock),
  );
}

describe("IdentityDomainPrincipalResolver", () => {
  it("constructs a principal only from verified identity and active server-owned records", async () => {
    await expect(resolverFor().resolve({})).resolves.toEqual({
      id: "synthetic-user-1",
      authenticationIssuer: "https://synthetic-idp.example.test",
      authenticationSessionId: "synthetic-session-1",
      authenticationExpiresAt: new Date("2026-08-21T01:00:00.000Z"),
      roleAssignments: [
        {
          role: "DOCTOR",
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
          active: true,
        },
      ],
      clinicMemberships: [
        {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
          active: true,
        },
      ],
      clinicalQualifications: [
        {
          type: "PHYSICIAN",
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
          active: true,
          practitionerReference:
            "PractitionerRole/synthetic-practitioner-role-1",
        },
      ],
    });
  });

  it("projects a reviewed identity display name for staff presentation only", async () => {
    const resolver = resolverFor(
      syntheticIdentityDomainSnapshot({
        user: {
          ...syntheticIdentityDomainSnapshot().user,
          displayName: "张医生",
        },
      }),
    );

    await expect(resolver.resolve({})).resolves.toMatchObject({
      id: "synthetic-user-1",
      displayName: "张医生",
      roleAssignments: [{ role: "DOCTOR" }],
    });
  });

  it("ignores client-provided role, qualification, and scope input", async () => {
    const resolver = resolverFor();

    await expect(
      resolver.resolve({
        headers: {
          "x-tenant-id": "attacker-tenant",
          "x-clinic-id": "attacker-clinic",
          "x-role": "CLINIC_ADMIN",
          "x-clinical-qualification": "PHYSICIAN",
        },
        body: { tenantId: "attacker-tenant", role: "CLINIC_ADMIN" },
      }),
    ).resolves.toMatchObject({
      id: "synthetic-user-1",
      authenticationIssuer: "https://synthetic-idp.example.test",
      roleAssignments: [{ role: "DOCTOR", tenantId: "synthetic-tenant-a" }],
      clinicMemberships: [{ clinicId: "synthetic-clinic-a" }],
    });
  });

  it("rejects expired verified identity and inactive or unmapped Users", async () => {
    await expect(
      resolverFor(
        syntheticIdentityDomainSnapshot(),
        syntheticVerifiedIdentity({ expiresAt: syntheticIdentityClock }),
      ).resolve({}),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });

    await expect(
      resolverFor(
        syntheticIdentityDomainSnapshot({
          user: {
            ...syntheticIdentityDomainSnapshot().user,
            status: "SUSPENDED",
          },
        }),
      ).resolve({}),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });

    await expect(
      resolverFor(
        syntheticIdentityDomainSnapshot({
          user: {
            ...syntheticIdentityDomainSnapshot().user,
            subject: "different-subject",
          },
        }),
      ).resolve({}),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });

  it("filters inactive, out-of-window, and membership-scope-mismatched attributes before authorization", async () => {
    const principal = await resolverFor(
      syntheticIdentityDomainSnapshot({
        clinicMemberships: [syntheticClinicMembership()],
        roleAssignments: [
          syntheticRoleAssignment({
            tenantId: "synthetic-tenant-other",
            clinicId: "synthetic-clinic-other",
          }),
        ],
        qualificationProjections: [
          syntheticQualificationProjection({
            status: "EXPIRED",
            effectiveUntil: syntheticIdentityClock,
          }),
        ],
      }),
    ).resolve({});

    expect(principal).toEqual({
      id: "synthetic-user-1",
      authenticationIssuer: "https://synthetic-idp.example.test",
      authenticationSessionId: "synthetic-session-1",
      authenticationExpiresAt: new Date("2026-08-21T01:00:00.000Z"),
      roleAssignments: [],
      clinicMemberships: [
        {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
          active: true,
        },
      ],
      clinicalQualifications: [],
    });
    expect(
      evaluateAuthorization({
        principal,
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
        },
      }),
    ).toEqual({ outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" });
  });

  it("does not infer physician qualification from a Doctor role", async () => {
    const principal = await resolverFor(
      syntheticIdentityDomainSnapshot({ qualificationProjections: [] }),
    ).resolve({});

    expect(
      evaluateAuthorization({
        principal,
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: {
          tenantId: "synthetic-tenant-a",
          clinicId: "synthetic-clinic-a",
        },
      }),
    ).toEqual({
      outcome: "DENY",
      reason: "CLINICAL_QUALIFICATION_REQUIRED",
    });
  });

  it("maps every unauthenticated verification result to stable authentication failure", async () => {
    for (const failureCode of [
      "ASSERTION_MISSING",
      "ASSERTION_MALFORMED",
      "ASSERTION_INVALID",
      "ASSERTION_EXPIRED",
      "ASSERTION_REVOKED",
      "IDENTITY_PROVIDER_UNAVAILABLE",
    ] as const) {
      await expect(
        resolverFor(syntheticIdentityDomainSnapshot(), {
          authenticationState: "UNAUTHENTICATED",
          failureCode,
          retryable: failureCode === "IDENTITY_PROVIDER_UNAVAILABLE",
        }).resolve({}),
      ).rejects.toMatchObject({
        statusCode: 401,
        code: "AUTHENTICATION_REQUIRED",
      });
    }
  });

  it("rejects unbounded authentication metadata before repository lookup", async () => {
    await expect(
      resolverFor(
        syntheticIdentityDomainSnapshot(),
        syntheticVerifiedIdentity({
          authenticationMethods: Array.from({ length: 9 }, () => "synthetic"),
        }),
      ).resolve({}),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });

    await expect(
      resolverFor(
        syntheticIdentityDomainSnapshot(),
        syntheticVerifiedIdentity({ authenticationStrength: " " }),
      ).resolve({}),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });
});
