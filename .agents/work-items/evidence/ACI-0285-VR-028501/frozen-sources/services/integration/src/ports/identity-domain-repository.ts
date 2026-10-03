import type {
  ClinicMembership,
  IdentityDomainSnapshot,
  IdentityScope,
  QualificationProjection,
  RoleAssignment,
  User,
} from "../domain/identity-domain.js";

export interface IdentityEvaluationContext {
  /** Trusted server evaluation time; never derived from the request. */
  at: Date;
}

export interface ScopedIdentityLookup extends IdentityEvaluationContext {
  scope?: IdentityScope;
}

/**
 * Reads the server-owned identity domain after an external identity has
 * already been verified by a separate adapter. Repository inputs never include
 * request headers, URL/body scope, role claims, qualification claims, or UI
 * permission state.
 */
export interface IdentityDomainRepository {
  /**
   * Returns active, server-owned identity snapshots for one exact clinic scope.
   * This read is for projections only and does not create, mutate, or grant access.
   */
  findClinicSnapshots(
    input: ScopedIdentityLookup & { scope: IdentityScope },
  ): Promise<readonly IdentityDomainSnapshot[]>;

  findUserByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
  }): Promise<User | undefined>;

  findClinicMemberships(
    input: ScopedIdentityLookup & { userId: string },
  ): Promise<readonly ClinicMembership[]>;

  findRoleAssignments(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly RoleAssignment[]>;

  findQualificationProjections(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly QualificationProjection[]>;

  /**
   * Compatibility composition for the existing principal-construction seam.
   * Implementations must apply the same parent, scope, lifecycle, and
   * defensive-copy rules as the granular reads above.
   */
  findByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined>;

  findByUserId(input: {
    userId: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined>;
}
