import type {
  ClinicMembership,
  IdentityDomainSnapshot,
  QualificationProjection,
  RoleAssignment,
  User,
} from "../domain/identity-domain.js";
import type {
  IdentityVerificationResult,
  VerifiedIdentity,
  VerifiedIdentityResolver,
} from "../ports/verified-identity-resolver.js";

export const syntheticIdentityClock = new Date("2026-08-21T00:00:00.000Z");

function copyIdentity(identity: VerifiedIdentity): VerifiedIdentity {
  return {
    ...identity,
    authenticationMethods: [...identity.authenticationMethods],
    authenticatedAt: new Date(identity.authenticatedAt),
    expiresAt: new Date(identity.expiresAt),
  };
}

function copyVerificationResult(
  result: IdentityVerificationResult,
): IdentityVerificationResult {
  return result.authenticationState === "AUTHENTICATED"
    ? copyIdentity(result)
    : { ...result };
}

/**
 * Synthetic test-only implementation. It intentionally ignores every request
 * field so headers, browser state, and payload values cannot forge identity.
 */
export class SyntheticVerifiedIdentityResolver implements VerifiedIdentityResolver {
  constructor(private readonly result: IdentityVerificationResult) {}

  async verifyRequestIdentity(): Promise<IdentityVerificationResult> {
    return copyVerificationResult(this.result);
  }

  async resolveVerifiedIdentity(): Promise<IdentityVerificationResult> {
    return copyVerificationResult(this.result);
  }
}

export function syntheticVerifiedIdentity(
  overrides: Partial<VerifiedIdentity> = {},
): VerifiedIdentity {
  return {
    issuer: "https://synthetic-idp.example.test",
    subject: "synthetic-subject-1",
    sessionId: "synthetic-session-1",
    authenticationState: "AUTHENTICATED",
    authenticationMethods: ["synthetic"],
    authenticatedAt: new Date("2026-08-20T23:55:00.000Z"),
    expiresAt: new Date("2026-08-21T01:00:00.000Z"),
    ...overrides,
  };
}

export function syntheticUser(overrides: Partial<User> = {}): User {
  return {
    userId: "synthetic-user-1",
    issuer: "https://synthetic-idp.example.test",
    subject: "synthetic-subject-1",
    status: "ACTIVE",
    identityVersion: 1,
    ...overrides,
  };
}

export function syntheticClinicMembership(
  overrides: Partial<ClinicMembership> = {},
): ClinicMembership {
  return {
    membershipId: "synthetic-membership-1",
    userId: "synthetic-user-1",
    tenantId: "synthetic-tenant-a",
    clinicId: "synthetic-clinic-a",
    status: "ACTIVE",
    effectiveFrom: new Date("2026-08-20T00:00:00.000Z"),
    membershipVersion: 1,
    ...overrides,
  };
}

export function syntheticRoleAssignment(
  overrides: Partial<RoleAssignment> = {},
): RoleAssignment {
  return {
    roleAssignmentId: "synthetic-role-assignment-1",
    membershipId: "synthetic-membership-1",
    tenantId: "synthetic-tenant-a",
    clinicId: "synthetic-clinic-a",
    role: "DOCTOR",
    status: "ACTIVE",
    effectiveFrom: new Date("2026-08-20T00:00:00.000Z"),
    assignmentVersion: 1,
    ...overrides,
  };
}

export function syntheticQualificationProjection(
  overrides: Partial<QualificationProjection> = {},
): QualificationProjection {
  return {
    qualificationId: "synthetic-qualification-1",
    membershipId: "synthetic-membership-1",
    tenantId: "synthetic-tenant-a",
    clinicId: "synthetic-clinic-a",
    type: "PHYSICIAN",
    status: "ACTIVE",
    effectiveFrom: new Date("2026-08-20T00:00:00.000Z"),
    qualificationVersion: 1,
    practitionerReference: "PractitionerRole/synthetic-practitioner-role-1",
    ...overrides,
  };
}

export function syntheticIdentityDomainSnapshot(
  overrides: Partial<IdentityDomainSnapshot> = {},
): IdentityDomainSnapshot {
  return {
    user: syntheticUser(),
    clinicMemberships: [syntheticClinicMembership()],
    roleAssignments: [syntheticRoleAssignment()],
    qualificationProjections: [syntheticQualificationProjection()],
    ...overrides,
  };
}
