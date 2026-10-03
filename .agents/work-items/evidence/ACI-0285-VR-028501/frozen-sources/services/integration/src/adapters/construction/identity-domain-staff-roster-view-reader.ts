import type { ResourceScope } from "../../domain/authorization.js";
import type {
  StaffRosterEntry,
  StaffRosterView,
} from "../../domain/clinic-admin.js";
import type { IdentityDomainRepository } from "../../ports/identity-domain-repository.js";
import type { StaffRosterViewReader } from "../../ports/staff-roster-view-reader.js";

const rosterRoles = new Set(["DOCTOR", "NURSE"]);

/**
 * Read-only projection over server-owned identity data. It never creates
 * staff records, assignments, qualifications, or Practitioner resources.
 */
export class IdentityDomainStaffRosterViewReader implements StaffRosterViewReader {
  constructor(
    private readonly identityDomainRepository: IdentityDomainRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async read(scope: ResourceScope): Promise<StaffRosterView> {
    const at = this.now();
    const snapshots = await this.identityDomainRepository.findClinicSnapshots({
      scope,
      at,
    });
    const staff: StaffRosterEntry[] = [];

    for (const snapshot of snapshots) {
      for (const membership of snapshot.clinicMemberships) {
        const roles = snapshot.roleAssignments
          .filter(
            (assignment) => assignment.membershipId === membership.membershipId,
          )
          .map((assignment) => assignment.role)
          .filter((role, index, allRoles) => allRoles.indexOf(role) === index);

        if (!roles.some((role) => rosterRoles.has(role))) continue;

        const physicianConfirmed = snapshot.qualificationProjections.some(
          (projection) =>
            projection.membershipId === membership.membershipId &&
            projection.type === "PHYSICIAN",
        );

        staff.push({
          membershipId: membership.membershipId,
          ...(snapshot.user.displayName
            ? { displayName: snapshot.user.displayName }
            : {}),
          roles,
          qualificationSummary: physicianConfirmed
            ? "physician-confirmed"
            : "not-confirmed",
          status: "active",
        });
      }
    }

    staff.sort((left, right) =>
      (left.displayName ?? left.membershipId).localeCompare(
        right.displayName ?? right.membershipId,
        "zh-CN",
      ),
    );

    return {
      state: staff.length > 0 ? "available" : "empty",
      staff,
      asOf: at.toISOString(),
    };
  }
}
