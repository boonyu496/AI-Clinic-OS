import type { ClinicRole } from "./authorization-actions.js";
import type { AuthenticatedPrincipal, ResourceScope } from "./authorization.js";

const workspaceRolePriority: readonly ClinicRole[] = [
  "DOCTOR",
  "NURSE",
  "CLINIC_ADMIN",
  "PLATFORM_ADMIN",
];

/**
 * Derive the Doctor Web shell from trusted role assignments in the current
 * tenant/clinic. The client must not pick or default this value.
 *
 * SOLO doctors who also hold CLINIC_ADMIN still receive DOCTOR so the
 * perspective switcher remains available; extra assignments do not grant
 * extra server permissions.
 */
export function resolveClinicWorkspaceRole(
  principal: AuthenticatedPrincipal,
  resourceScope: ResourceScope,
): ClinicRole | null {
  const activeRoles = new Set(
    principal.roleAssignments
      .filter(
        (assignment) =>
          assignment.active &&
          assignment.tenantId === resourceScope.tenantId &&
          assignment.clinicId === resourceScope.clinicId,
      )
      .map((assignment) => assignment.role),
  );
  return workspaceRolePriority.find((role) => activeRoles.has(role)) ?? null;
}
