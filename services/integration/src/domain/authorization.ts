import {
  authorizationActionDefinition,
  isAuthorizationAction,
  type AuthorizationAction,
  type ClinicalQualificationType,
  type ClinicRole,
} from "./authorization-actions.js";

export type {
  AuthorizationAction,
  ClinicalQualificationType,
  ClinicRole,
} from "./authorization-actions.js";

export interface TenantClinicScope {
  tenantId: string;
  clinicId: string;
}

/**
 * A protected resource scope must be derived by the server, never granted from
 * browser state, request headers, URLs, or request bodies.
 */
export interface ResourceScope extends TenantClinicScope {
  patientId?: string;
  encounterId?: string;
}

interface ScopedGrant extends TenantClinicScope {
  active: boolean;
  patientIds?: readonly string[];
  encounterIds?: readonly string[];
}

/** A role is a scoped authorization grant, not a User or a professional identity. */
export interface RoleAssignment extends ScopedGrant {
  role: ClinicRole;
}

export interface ClinicMembership extends TenantClinicScope {
  active: boolean;
}

/** A qualification is independent from a role and is not a FHIR Practitioner record. */
export interface ClinicalQualification extends TenantClinicScope {
  type: ClinicalQualificationType;
  active: boolean;
}

/**
 * A trusted, already-authenticated request subject. It deliberately has no User
 * lifecycle or FHIR Practitioner fields: User != Doctor and FHIR Practitioner != IAM User.
 */
export interface AuthenticatedPrincipal {
  principalId: string;
  roleAssignments: readonly RoleAssignment[];
  clinicMemberships: readonly ClinicMembership[];
  clinicalQualifications: readonly ClinicalQualification[];
}

export interface AuthorizationRequest {
  principal: AuthenticatedPrincipal;
  action: AuthorizationAction | string;
  resourceScope: ResourceScope;
}

export type AuthorizationDecision =
  | { outcome: "ALLOW" }
  | { outcome: "DENY"; reason: AuthorizationDenyReason };

export type AuthorizationDenyReason =
  | "ACTION_NOT_SUPPORTED"
  | "ROLE_ASSIGNMENT_REQUIRED"
  | "CLINIC_MEMBERSHIP_REQUIRED"
  | "CLINICAL_QUALIFICATION_REQUIRED"
  | "PATIENT_SCOPE_REQUIRED"
  | "ENCOUNTER_SCOPE_REQUIRED";

function matchesTenantClinicScope(
  grant: TenantClinicScope,
  resourceScope: ResourceScope,
): boolean {
  return (
    grant.tenantId === resourceScope.tenantId &&
    grant.clinicId === resourceScope.clinicId
  );
}

function matchingAllowedRoleAssignments(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
  allowedRoles: readonly ClinicRole[],
): readonly RoleAssignment[] {
  return principal.roleAssignments.filter(
    (assignment) =>
      assignment.active &&
      allowedRoles.includes(assignment.role) &&
      matchesTenantClinicScope(assignment, resourceScope),
  );
}

function hasActiveClinicMembership(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
): boolean {
  return principal.clinicMemberships.some(
    (membership) =>
      membership.active && matchesTenantClinicScope(membership, resourceScope),
  );
}

function hasRequiredClinicalQualification(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
  requiredQualification: ClinicalQualificationType,
): boolean {
  return principal.clinicalQualifications.some(
    (qualification) =>
      qualification.active &&
      qualification.type === requiredQualification &&
      matchesTenantClinicScope(qualification, resourceScope),
  );
}

function hasScopedGrant(
  assignments: readonly RoleAssignment[],
  resourceId: string | undefined,
  selector: (assignment: RoleAssignment) => readonly string[] | undefined,
): boolean {
  if (resourceId === undefined) {
    return true;
  }

  return assignments.some((assignment) => selector(assignment)?.includes(resourceId));
}

/**
 * Minimal server-side authorization policy. It returns ALLOW only for a catalogued
 * action with matching active role, membership, qualification (when required), and
 * every resource scope dimension supplied by the protected resource. Unknown or
 * incomplete authority always fails closed.
 */
export function evaluateAuthorization(
  request: AuthorizationRequest,
): AuthorizationDecision {
  if (!isAuthorizationAction(request.action)) {
    return { outcome: "DENY", reason: "ACTION_NOT_SUPPORTED" };
  }

  const actionDefinition = authorizationActionDefinition(request.action);
  const matchingRoles = matchingAllowedRoleAssignments(
    request.principal,
    request.resourceScope,
    actionDefinition.allowedRoles,
  );

  if (matchingRoles.length === 0) {
    return { outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" };
  }

  if (!hasActiveClinicMembership(request.principal, request.resourceScope)) {
    return { outcome: "DENY", reason: "CLINIC_MEMBERSHIP_REQUIRED" };
  }

  if (
    actionDefinition.requiredQualification &&
    !hasRequiredClinicalQualification(
      request.principal,
      request.resourceScope,
      actionDefinition.requiredQualification,
    )
  ) {
    return { outcome: "DENY", reason: "CLINICAL_QUALIFICATION_REQUIRED" };
  }

  if (
    !hasScopedGrant(
      matchingRoles,
      request.resourceScope.patientId,
      (assignment) => assignment.patientIds,
    )
  ) {
    return { outcome: "DENY", reason: "PATIENT_SCOPE_REQUIRED" };
  }

  if (
    !hasScopedGrant(
      matchingRoles,
      request.resourceScope.encounterId,
      (assignment) => assignment.encounterIds,
    )
  ) {
    return { outcome: "DENY", reason: "ENCOUNTER_SCOPE_REQUIRED" };
  }

  return { outcome: "ALLOW" };
}
