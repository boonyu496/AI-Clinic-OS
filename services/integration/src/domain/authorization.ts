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

export interface RoleAssignment {
  role: ClinicRole;
  tenantId: string;
  clinicId: string;
  active: boolean;
}

export interface ClinicMembership {
  tenantId: string;
  clinicId: string;
  active: boolean;
}

export interface ClinicalQualification {
  type: ClinicalQualificationType;
  tenantId: string;
  clinicId: string;
  active: boolean;
  practitionerReference?: string;
}

/**
 * 认证后、仅由服务端可信身份上下文创建的请求主体。
 * 请求头、浏览器存储和前端权限标记不得作为该对象的来源。
 */
export interface AuthenticatedPrincipal {
  id: string;
  /** Trusted OIDC sid/jti; never populated from a client role or scope header. */
  authenticationIssuer?: string;
  authenticationSessionId?: string;
  authenticationExpiresAt?: Date;
  /**
   * Optional reviewed staff display name from the identity domain.
   * Presentation only: never used as an authorization, role, or qualification input.
   */
  displayName?: string;
  roleAssignments: readonly RoleAssignment[];
  clinicMemberships: readonly ClinicMembership[];
  clinicalQualifications: readonly ClinicalQualification[];
}

export interface ResourceScope {
  tenantId: string;
  clinicId: string;
}

export interface AuthorizationRequest {
  principal: AuthenticatedPrincipal;
  action: AuthorizationAction | string;
  resourceScope: ResourceScope;
}

export type AuthorizationDecision =
  { outcome: "ALLOW" } | { outcome: "DENY"; reason: AuthorizationDenyReason };

export type AuthorizationDenyReason =
  | "ACTION_NOT_SUPPORTED"
  | "ROLE_ASSIGNMENT_REQUIRED"
  | "CLINIC_MEMBERSHIP_REQUIRED"
  | "CLINICAL_QUALIFICATION_REQUIRED";

function matchesScope(
  assignment: ResourceScope,
  resourceScope: ResourceScope,
): boolean {
  return (
    assignment.tenantId === resourceScope.tenantId &&
    assignment.clinicId === resourceScope.clinicId
  );
}

function hasAllowedRole(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
  allowedRoles: readonly ClinicRole[],
): boolean {
  return principal.roleAssignments.some(
    (assignment) =>
      assignment.active &&
      allowedRoles.includes(assignment.role) &&
      matchesScope(assignment, resourceScope),
  );
}

function hasActiveClinicMembership(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
): boolean {
  return principal.clinicMemberships.some(
    (membership) =>
      membership.active && matchesScope(membership, resourceScope),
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
      matchesScope(qualification, resourceScope),
  );
}

/**
 * 最小服务端授权策略。目录外动作或不完整的可信授权属性均默认拒绝。
 */
export function evaluateAuthorization(
  request: AuthorizationRequest,
): AuthorizationDecision {
  if (!isAuthorizationAction(request.action)) {
    return { outcome: "DENY", reason: "ACTION_NOT_SUPPORTED" };
  }

  const actionDefinition = authorizationActionDefinition(request.action);

  if (
    !hasAllowedRole(
      request.principal,
      request.resourceScope,
      actionDefinition.allowedRoles,
    )
  ) {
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

  return { outcome: "ALLOW" };
}
