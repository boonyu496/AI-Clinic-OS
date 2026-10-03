import type {
  ClinicalQualificationType,
  ClinicRole,
} from "./authorization-actions.js";

export type IdentityUserStatus =
  "PENDING" | "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

export type ClinicMembershipStatus =
  "PENDING" | "ACTIVE" | "SUSPENDED" | "EXPIRED" | "REVOKED";

export type RoleAssignmentStatus =
  "PENDING" | "ACTIVE" | "SUSPENDED" | "EXPIRED" | "REVOKED";

export type QualificationProjectionStatus =
  "PENDING" | "ACTIVE" | "SUSPENDED" | "EXPIRED" | "REVOKED";

export interface IdentityScope {
  tenantId: string;
  clinicId: string;
}

/**
 * A server-owned identity anchor. It is not a role, Practitioner, membership,
 * clinic scope, or authorization grant.
 */
export interface User {
  userId: string;
  issuer: string;
  subject: string;
  /**
   * Optional reviewed display projection for read-only staff presentation.
   * It is not an identity claim, a role, a qualification, or an authorization input.
   */
  displayName?: string;
  status: IdentityUserStatus;
  identityVersion: number;
}

/**
 * The server-owned relationship that grants a User access to one tenant/clinic.
 */
export interface ClinicMembership extends IdentityScope {
  membershipId: string;
  userId: string;
  status: ClinicMembershipStatus;
  effectiveFrom?: Date;
  effectiveUntil?: Date;
  membershipVersion: number;
}

/**
 * A scoped business role. It does not establish professional qualification.
 */
export interface RoleAssignment extends IdentityScope {
  roleAssignmentId: string;
  membershipId: string;
  role: ClinicRole;
  status: RoleAssignmentStatus;
  effectiveFrom?: Date;
  effectiveUntil?: Date;
  assignmentVersion: number;
}

/**
 * A scoped, reviewed authorization projection. Practitioner data remains in
 * Medplum/FHIR; this contract retains only the reference required by policy.
 */
export interface QualificationProjection extends IdentityScope {
  qualificationId: string;
  membershipId: string;
  type: ClinicalQualificationType;
  status: QualificationProjectionStatus;
  effectiveFrom?: Date;
  effectiveUntil?: Date;
  qualificationVersion: number;
  practitionerReference: string;
}

export interface IdentityDomainSnapshot {
  user: User;
  clinicMemberships: readonly ClinicMembership[];
  roleAssignments: readonly RoleAssignment[];
  qualificationProjections: readonly QualificationProjection[];
}

interface EffectiveDatedIdentityRecord {
  effectiveFrom?: Date;
  effectiveUntil?: Date;
}

export function isEffectiveAt(
  record: EffectiveDatedIdentityRecord,
  now: Date,
): boolean {
  return (
    (!record.effectiveFrom ||
      record.effectiveFrom.getTime() <= now.getTime()) &&
    (!record.effectiveUntil || record.effectiveUntil.getTime() > now.getTime())
  );
}

export function isActiveUser(user: User): boolean {
  return user.status === "ACTIVE";
}

export function isActiveMembership(
  membership: ClinicMembership,
  now: Date,
): boolean {
  return membership.status === "ACTIVE" && isEffectiveAt(membership, now);
}

export function isActiveRoleAssignment(
  assignment: RoleAssignment,
  now: Date,
): boolean {
  return assignment.status === "ACTIVE" && isEffectiveAt(assignment, now);
}

export function isActiveQualificationProjection(
  projection: QualificationProjection,
  now: Date,
): boolean {
  return (
    projection.status === "ACTIVE" &&
    projection.practitionerReference.trim().length > 0 &&
    isEffectiveAt(projection, now)
  );
}

export function hasExactScope(
  left: IdentityScope,
  right: IdentityScope,
): boolean {
  return left.tenantId === right.tenantId && left.clinicId === right.clinicId;
}
