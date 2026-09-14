import type {
  ClinicMembership,
  IdentityDomainSnapshot,
  IdentityScope,
  QualificationProjection,
  RoleAssignment,
  User,
} from "../../domain/identity-domain.js";
import {
  hasExactScope,
  isActiveMembership,
  isActiveQualificationProjection,
  isActiveRoleAssignment,
  isActiveUser,
} from "../../domain/identity-domain.js";
import type {
  IdentityDomainRepository,
  ScopedIdentityLookup,
} from "../../ports/identity-domain-repository.js";

function identityKey(issuer: string, subject: string): string {
  return `${issuer}\u0000${subject}`;
}

function copyDate(value: Date): Date {
  return new Date(value);
}

function copyUser(user: User): User {
  return { ...user };
}

function copyMembership(membership: ClinicMembership): ClinicMembership {
  return {
    ...membership,
    ...(membership.effectiveFrom
      ? { effectiveFrom: copyDate(membership.effectiveFrom) }
      : {}),
    ...(membership.effectiveUntil
      ? { effectiveUntil: copyDate(membership.effectiveUntil) }
      : {}),
  };
}

function copyRoleAssignment(assignment: RoleAssignment): RoleAssignment {
  return {
    ...assignment,
    ...(assignment.effectiveFrom
      ? { effectiveFrom: copyDate(assignment.effectiveFrom) }
      : {}),
    ...(assignment.effectiveUntil
      ? { effectiveUntil: copyDate(assignment.effectiveUntil) }
      : {}),
  };
}

function copyQualification(
  projection: QualificationProjection,
): QualificationProjection {
  return {
    ...projection,
    ...(projection.effectiveFrom
      ? { effectiveFrom: copyDate(projection.effectiveFrom) }
      : {}),
    ...(projection.effectiveUntil
      ? { effectiveUntil: copyDate(projection.effectiveUntil) }
      : {}),
  };
}

function copySnapshot(
  snapshot: IdentityDomainSnapshot,
): IdentityDomainSnapshot {
  return {
    user: copyUser(snapshot.user),
    clinicMemberships: snapshot.clinicMemberships.map(copyMembership),
    roleAssignments: snapshot.roleAssignments.map(copyRoleAssignment),
    qualificationProjections:
      snapshot.qualificationProjections.map(copyQualification),
  };
}

function matchesScope(record: IdentityScope, scope: IdentityScope | undefined) {
  return !scope || hasExactScope(record, scope);
}

function assertUnique<T>(
  records: readonly T[],
  keyOf: (record: T) => string,
  message: string,
): void {
  const keys = new Set<string>();

  for (const record of records) {
    const key = keyOf(record);
    if (keys.has(key)) {
      throw new Error(message);
    }
    keys.add(key);
  }
}

/**
 * Synthetic-data construction adapter only. It deliberately has no request,
 * database, provider, or runtime configuration dependency.
 *
 * The adapter is intentionally read-only. It enforces parent ownership,
 * exact tenant/clinic scope, and active effective-dated lifecycle at the
 * persistence boundary before data can reach principal construction.
 */
export class InMemoryIdentityDomainRepository implements IdentityDomainRepository {
  private readonly snapshotsByVerifiedIdentity: ReadonlyMap<
    string,
    IdentityDomainSnapshot
  >;

  constructor(snapshots: readonly IdentityDomainSnapshot[]) {
    const entries = new Map<string, IdentityDomainSnapshot>();

    for (const snapshot of snapshots) {
      const key = identityKey(snapshot.user.issuer, snapshot.user.subject);

      if (entries.has(key)) {
        throw new Error(
          "Synthetic identity snapshots require unique issuer-subject pairs.",
        );
      }

      assertUnique(
        snapshot.clinicMemberships,
        (membership) => membership.membershipId,
        "Synthetic memberships require unique membership IDs.",
      );
      assertUnique(
        snapshot.roleAssignments,
        (assignment) => assignment.roleAssignmentId,
        "Synthetic role assignments require unique role assignment IDs.",
      );
      assertUnique(
        snapshot.qualificationProjections,
        (projection) => projection.qualificationId,
        "Synthetic qualifications require unique qualification IDs.",
      );

      entries.set(key, copySnapshot(snapshot));
    }

    this.snapshotsByVerifiedIdentity = entries;
  }

  async findClinicSnapshots(
    input: ScopedIdentityLookup & { scope: IdentityScope },
  ): Promise<readonly IdentityDomainSnapshot[]> {
    const snapshots: IdentityDomainSnapshot[] = [];

    for (const snapshot of this.snapshotsByVerifiedIdentity.values()) {
      if (!isActiveUser(snapshot.user)) continue;

      const memberships = snapshot.clinicMemberships
        .filter(
          (membership) =>
            membership.userId === snapshot.user.userId &&
            hasExactScope(membership, input.scope) &&
            isActiveMembership(membership, input.at),
        )
        .map(copyMembership);
      const membershipIds = new Set(
        memberships.map((membership) => membership.membershipId),
      );

      if (membershipIds.size === 0) continue;

      const roleAssignments = snapshot.roleAssignments
        .filter(
          (assignment) =>
            membershipIds.has(assignment.membershipId) &&
            hasExactScope(assignment, input.scope) &&
            isActiveRoleAssignment(assignment, input.at),
        )
        .map(copyRoleAssignment);
      const qualificationProjections = snapshot.qualificationProjections
        .filter(
          (projection) =>
            membershipIds.has(projection.membershipId) &&
            hasExactScope(projection, input.scope) &&
            isActiveQualificationProjection(projection, input.at),
        )
        .map(copyQualification);

      snapshots.push(
        copySnapshot({
          user: snapshot.user,
          clinicMemberships: memberships,
          roleAssignments,
          qualificationProjections,
        }),
      );
    }

    return snapshots;
  }

  async findUserByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
  }): Promise<User | undefined> {
    const snapshot = this.snapshotsByVerifiedIdentity.get(
      identityKey(input.issuer, input.subject),
    );

    if (!snapshot || !isActiveUser(snapshot.user)) {
      return undefined;
    }

    return copyUser(snapshot.user);
  }

  async findClinicMemberships(
    input: ScopedIdentityLookup & { userId: string },
  ): Promise<readonly ClinicMembership[]> {
    const snapshot = this.findSnapshotByUserId(input.userId);

    if (!snapshot || !isActiveUser(snapshot.user)) {
      return [];
    }

    return snapshot.clinicMemberships
      .filter(
        (membership) =>
          membership.userId === input.userId &&
          matchesScope(membership, input.scope) &&
          isActiveMembership(membership, input.at),
      )
      .map(copyMembership);
  }

  async findRoleAssignments(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly RoleAssignment[]> {
    const snapshot = this.findSnapshotContainingMembership(input.membershipId);
    const membership = snapshot?.clinicMemberships.find(
      (candidate) => candidate.membershipId === input.membershipId,
    );

    if (
      !snapshot ||
      !membership ||
      !isActiveUser(snapshot.user) ||
      !isActiveMembership(membership, input.at) ||
      !matchesScope(membership, input.scope)
    ) {
      return [];
    }

    return snapshot.roleAssignments
      .filter(
        (assignment) =>
          assignment.membershipId === input.membershipId &&
          hasExactScope(assignment, membership) &&
          matchesScope(assignment, input.scope) &&
          isActiveRoleAssignment(assignment, input.at),
      )
      .map(copyRoleAssignment);
  }

  async findQualificationProjections(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly QualificationProjection[]> {
    const snapshot = this.findSnapshotContainingMembership(input.membershipId);
    const membership = snapshot?.clinicMemberships.find(
      (candidate) => candidate.membershipId === input.membershipId,
    );

    if (
      !snapshot ||
      !membership ||
      !isActiveUser(snapshot.user) ||
      !isActiveMembership(membership, input.at) ||
      !matchesScope(membership, input.scope)
    ) {
      return [];
    }

    return snapshot.qualificationProjections
      .filter(
        (projection) =>
          projection.membershipId === input.membershipId &&
          hasExactScope(projection, membership) &&
          matchesScope(projection, input.scope) &&
          isActiveQualificationProjection(projection, input.at),
      )
      .map(copyQualification);
  }

  async findByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined> {
    const snapshot = this.snapshotsByVerifiedIdentity.get(
      identityKey(input.issuer, input.subject),
    );
    const at = input.at ?? new Date();

    if (!snapshot || !isActiveUser(snapshot.user)) {
      return undefined;
    }

    const memberships = await this.findClinicMemberships({
      userId: snapshot.user.userId,
      at,
    });
    const membershipIds = new Set(
      memberships.map((membership) => membership.membershipId),
    );
    const roleAssignments = (
      await Promise.all(
        memberships.map((membership) =>
          this.findRoleAssignments({
            membershipId: membership.membershipId,
            scope: membership,
            at,
          }),
        ),
      )
    ).flat();
    const qualificationProjections = (
      await Promise.all(
        memberships.map((membership) =>
          this.findQualificationProjections({
            membershipId: membership.membershipId,
            scope: membership,
            at,
          }),
        ),
      )
    ).flat();

    return copySnapshot({
      user: snapshot.user,
      clinicMemberships: memberships.filter((membership) =>
        membershipIds.has(membership.membershipId),
      ),
      roleAssignments,
      qualificationProjections,
    });
  }

  async findByUserId(input: {
    userId: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined> {
    const snapshot = this.findSnapshotByUserId(input.userId);
    if (!snapshot) return undefined;
    return this.findByVerifiedIdentity({
      issuer: snapshot.user.issuer,
      subject: snapshot.user.subject,
      ...(input.at ? { at: input.at } : {}),
    });
  }

  private findSnapshotByUserId(
    userId: string,
  ): IdentityDomainSnapshot | undefined {
    return [...this.snapshotsByVerifiedIdentity.values()].find(
      (snapshot) => snapshot.user.userId === userId,
    );
  }

  private findSnapshotContainingMembership(
    membershipId: string,
  ): IdentityDomainSnapshot | undefined {
    return [...this.snapshotsByVerifiedIdentity.values()].find((snapshot) =>
      snapshot.clinicMemberships.some(
        (membership) => membership.membershipId === membershipId,
      ),
    );
  }
}
