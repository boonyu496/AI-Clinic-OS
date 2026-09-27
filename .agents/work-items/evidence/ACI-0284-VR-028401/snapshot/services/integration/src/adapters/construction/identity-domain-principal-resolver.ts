import type {
  AuthenticatedPrincipal,
  ClinicalQualification,
  ClinicMembership as AuthorizedClinicMembership,
  RoleAssignment as AuthorizedRoleAssignment,
} from "../../domain/authorization.js";
import {
  hasExactScope,
  isActiveMembership,
  isActiveQualificationProjection,
  isActiveRoleAssignment,
  isActiveUser,
  type ClinicMembership,
  type IdentityDomainSnapshot,
} from "../../domain/identity-domain.js";
import { AppError } from "../../errors.js";
import type { IdentityDomainRepository } from "../../ports/identity-domain-repository.js";
import type { PrincipalResolver } from "../../ports/principal-resolver.js";
import {
  isAuthenticatedIdentity,
  type IdentityVerificationResult,
  type VerifiedIdentity,
  type VerifiedIdentityResolver,
} from "../../ports/verified-identity-resolver.js";

function authenticationRequired(): AppError {
  return new AppError(401, "AUTHENTICATION_REQUIRED", "需要有效身份认证。");
}

function isUsableVerifiedIdentity(
  identity: VerifiedIdentity,
  now: Date,
): boolean {
  const methodsAreBounded =
    identity.authenticationMethods.length <= 8 &&
    identity.authenticationMethods.every(
      (method) => method.trim().length > 0 && method.length <= 64,
    );
  const strengthIsBounded =
    identity.authenticationStrength === undefined ||
    (identity.authenticationStrength.trim().length > 0 &&
      identity.authenticationStrength.length <= 64);

  return (
    identity.authenticationState === "AUTHENTICATED" &&
    identity.issuer.trim().length > 0 &&
    identity.subject.trim().length > 0 &&
    identity.sessionId.trim().length > 0 &&
    methodsAreBounded &&
    strengthIsBounded &&
    identity.authenticatedAt.getTime() <= now.getTime() &&
    identity.expiresAt.getTime() > now.getTime()
  );
}

function membershipsById(
  snapshot: IdentityDomainSnapshot,
  now: Date,
): ReadonlyMap<string, ClinicMembership> {
  return new Map(
    snapshot.clinicMemberships
      .filter(
        (membership) =>
          membership.userId === snapshot.user.userId &&
          isActiveMembership(membership, now),
      )
      .map((membership) => [membership.membershipId, membership]),
  );
}

function toAuthorizedMemberships(
  memberships: ReadonlyMap<string, ClinicMembership>,
): readonly AuthorizedClinicMembership[] {
  return [...memberships.values()].map(({ tenantId, clinicId }) => ({
    tenantId,
    clinicId,
    active: true,
  }));
}

function toAuthorizedRoleAssignments(
  snapshot: IdentityDomainSnapshot,
  memberships: ReadonlyMap<string, ClinicMembership>,
  now: Date,
): readonly AuthorizedRoleAssignment[] {
  return snapshot.roleAssignments.flatMap((assignment) => {
    const membership = memberships.get(assignment.membershipId);

    if (
      !membership ||
      !isActiveRoleAssignment(assignment, now) ||
      !hasExactScope(assignment, membership)
    ) {
      return [];
    }

    return [
      {
        role: assignment.role,
        tenantId: assignment.tenantId,
        clinicId: assignment.clinicId,
        active: true,
      },
    ];
  });
}

function toAuthorizedQualifications(
  snapshot: IdentityDomainSnapshot,
  memberships: ReadonlyMap<string, ClinicMembership>,
  now: Date,
): readonly ClinicalQualification[] {
  return snapshot.qualificationProjections.flatMap((projection) => {
    const membership = memberships.get(projection.membershipId);

    if (
      !membership ||
      !isActiveQualificationProjection(projection, now) ||
      !hasExactScope(projection, membership)
    ) {
      return [];
    }

    return [
      {
        type: projection.type,
        tenantId: projection.tenantId,
        clinicId: projection.clinicId,
        active: true,
        practitionerReference: projection.practitionerReference,
      },
    ];
  });
}

/**
 * A preparation boundary for future production principal construction. This
 * adapter does not validate OIDC/JWT material: its identity input must already
 * be verified by a separate server-side adapter. It never reads client role,
 * qualification, tenant, clinic, or browser state.
 */
export class IdentityDomainPrincipalResolver implements PrincipalResolver {
  constructor(
    private readonly verifiedIdentityResolver: VerifiedIdentityResolver,
    private readonly identityDomainRepository: IdentityDomainRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async resolve(request: unknown): Promise<AuthenticatedPrincipal> {
    const now = this.clock();
    let verification: IdentityVerificationResult;
    try {
      verification =
        await this.verifiedIdentityResolver.resolveVerifiedIdentity(request);
    } catch {
      throw authenticationRequired();
    }

    if (
      !isAuthenticatedIdentity(verification) ||
      !isUsableVerifiedIdentity(verification, now)
    ) {
      throw authenticationRequired();
    }

    const identity = verification;
    const snapshot = await this.identityDomainRepository.findByVerifiedIdentity(
      {
        issuer: identity.issuer,
        subject: identity.subject,
      },
    );
    const principal = principalFromIdentitySnapshot(snapshot, now);
    if (!principal) {
      throw authenticationRequired();
    }
    return {
      ...principal,
      authenticationIssuer: identity.issuer,
      authenticationSessionId: identity.sessionId,
      authenticationExpiresAt: identity.expiresAt,
    };
  }
}

export function principalFromIdentitySnapshot(
  snapshot: IdentityDomainSnapshot | undefined,
  now: Date,
): AuthenticatedPrincipal | undefined {
  if (!snapshot || !isActiveUser(snapshot.user)) {
    return undefined;
  }
  const activeMemberships = membershipsById(snapshot, now);
  const displayName = snapshot.user.displayName?.trim();
  return {
    id: snapshot.user.userId,
    ...(displayName ? { displayName } : {}),
    roleAssignments: toAuthorizedRoleAssignments(
      snapshot,
      activeMemberships,
      now,
    ),
    clinicMemberships: toAuthorizedMemberships(activeMemberships),
    clinicalQualifications: toAuthorizedQualifications(
      snapshot,
      activeMemberships,
      now,
    ),
  };
}
