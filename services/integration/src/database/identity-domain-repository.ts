import type {
  ClinicMembership,
  IdentityDomainSnapshot,
  IdentityScope,
  QualificationProjection,
  RoleAssignment,
  User,
} from "../domain/identity-domain.js";
import type {
  IdentityDomainRepository,
  ScopedIdentityLookup,
} from "../ports/identity-domain-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function user(row: Record<string, unknown>): User {
  const displayName =
    typeof row.display_name === "string" ? row.display_name.trim() : undefined;
  return {
    userId: String(row.id),
    issuer: String(row.issuer),
    subject: String(row.subject),
    ...(displayName ? { displayName } : {}),
    status: String(row.status) as User["status"],
    identityVersion: Number(row.identity_version),
  };
}

function membership(row: Record<string, unknown>): ClinicMembership {
  return {
    membershipId: String(row.id),
    userId: String(row.user_id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    status: String(row.status) as ClinicMembership["status"],
    effectiveFrom: new Date(row.effective_from as string),
    ...(row.effective_until
      ? { effectiveUntil: new Date(row.effective_until as string) }
      : {}),
    membershipVersion: Number(row.membership_version),
  };
}

function role(row: Record<string, unknown>): RoleAssignment {
  return {
    roleAssignmentId: String(row.id),
    membershipId: String(row.membership_id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    role: String(row.role) as RoleAssignment["role"],
    status: String(row.status) as RoleAssignment["status"],
    effectiveFrom: new Date(row.effective_from as string),
    ...(row.effective_until
      ? { effectiveUntil: new Date(row.effective_until as string) }
      : {}),
    assignmentVersion: Number(row.assignment_version),
  };
}

function qualification(row: Record<string, unknown>): QualificationProjection {
  return {
    qualificationId: String(row.id),
    membershipId: String(row.membership_id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    type: String(row.qualification_type) as QualificationProjection["type"],
    status: String(row.status) as QualificationProjection["status"],
    ...(row.effective_from
      ? { effectiveFrom: new Date(row.effective_from as string) }
      : {}),
    ...(row.effective_until
      ? { effectiveUntil: new Date(row.effective_until as string) }
      : {}),
    qualificationVersion: Number(row.qualification_version),
    practitionerReference: String(row.practitioner_reference),
  };
}

function scopeClause(scope: IdentityScope | undefined, offset: number) {
  return scope
    ? {
        sql: ` AND tenant_id = $${offset} AND clinic_id = $${offset + 1}`,
        values: [scope.tenantId, scope.clinicId] as const,
      }
    : { sql: "", values: [] as const };
}

export class PostgresIdentityDomainRepository implements IdentityDomainRepository {
  constructor(private readonly database: SqlExecutor) {}

  async findClinicSnapshots(
    input: ScopedIdentityLookup & { scope: IdentityScope },
  ): Promise<readonly IdentityDomainSnapshot[]> {
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT DISTINCT u.* FROM identity_user u
       JOIN identity_clinic_membership m ON m.user_id = u.id
       WHERE u.status = 'ACTIVE'
         AND m.tenant_id = $1 AND m.clinic_id = $2
         AND m.status = 'ACTIVE'
         AND m.effective_from <= $3
         AND (m.effective_until IS NULL OR m.effective_until > $3)`,
      [input.scope.tenantId, input.scope.clinicId, input.at.toISOString()],
    );
    const snapshots = await Promise.all(
      result.rows.map(async (row) => {
        const foundUser = user(row);
        const memberships = await this.findClinicMemberships({
          userId: foundUser.userId,
          scope: input.scope,
          at: input.at,
        });
        const roleAssignments = (
          await Promise.all(
            memberships.map((item) =>
              this.findRoleAssignments({
                membershipId: item.membershipId,
                scope: input.scope,
                at: input.at,
              }),
            ),
          )
        ).flat();
        const qualificationProjections = (
          await Promise.all(
            memberships.map((item) =>
              this.findQualificationProjections({
                membershipId: item.membershipId,
                scope: input.scope,
                at: input.at,
              }),
            ),
          )
        ).flat();
        return {
          user: foundUser,
          clinicMemberships: memberships,
          roleAssignments,
          qualificationProjections,
        } satisfies IdentityDomainSnapshot;
      }),
    );
    return snapshots;
  }

  async findUserByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
  }): Promise<User | undefined> {
    const result = await this.database.query<Record<string, unknown>>(
      "SELECT * FROM identity_user WHERE issuer = $1 AND subject = $2",
      [input.issuer, input.subject],
    );
    return result.rows[0] ? user(result.rows[0]) : undefined;
  }

  async findByUserId(input: {
    userId: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined> {
    const result = await this.database.query<Record<string, unknown>>(
      "SELECT * FROM identity_user WHERE id = $1",
      [input.userId],
    );
    const foundUser = result.rows[0] ? user(result.rows[0]) : undefined;
    if (!foundUser) return undefined;
    return this.composeSnapshot(foundUser, input.at ?? new Date());
  }

  async findClinicMemberships(
    input: ScopedIdentityLookup & { userId: string },
  ): Promise<readonly ClinicMembership[]> {
    const scoped = scopeClause(input.scope, 3);
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT * FROM identity_clinic_membership
       WHERE user_id = $1
         AND status = 'ACTIVE'
         AND effective_from <= $2
         AND (effective_until IS NULL OR effective_until > $2)${scoped.sql}`,
      [input.userId, input.at.toISOString(), ...scoped.values],
    );
    return result.rows.map(membership);
  }

  async findRoleAssignments(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly RoleAssignment[]> {
    const scoped = scopeClause(input.scope, 3);
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT * FROM identity_role_assignment
       WHERE membership_id = $1
         AND status = 'ACTIVE'
         AND effective_from <= $2
         AND (effective_until IS NULL OR effective_until > $2)${scoped.sql}`,
      [input.membershipId, input.at.toISOString(), ...scoped.values],
    );
    return result.rows.map(role);
  }

  async findQualificationProjections(
    input: ScopedIdentityLookup & { membershipId: string },
  ): Promise<readonly QualificationProjection[]> {
    const scoped = scopeClause(input.scope, 3);
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT * FROM identity_qualification_projection
       WHERE membership_id = $1
         AND status = 'ACTIVE'
         AND (effective_from IS NULL OR effective_from <= $2)
         AND (effective_until IS NULL OR effective_until > $2)${scoped.sql}`,
      [input.membershipId, input.at.toISOString(), ...scoped.values],
    );
    return result.rows.map(qualification);
  }

  async findByVerifiedIdentity(input: {
    issuer: string;
    subject: string;
    at?: Date;
  }): Promise<IdentityDomainSnapshot | undefined> {
    const foundUser = await this.findUserByVerifiedIdentity(input);
    if (!foundUser) return undefined;
    return this.composeSnapshot(foundUser, input.at ?? new Date());
  }

  private async composeSnapshot(
    foundUser: User,
    at: Date,
  ): Promise<IdentityDomainSnapshot> {
    const memberships = await this.findClinicMemberships({
      userId: foundUser.userId,
      at,
    });
    const roleAssignments = (
      await Promise.all(
        memberships.map((item) =>
          this.findRoleAssignments({
            membershipId: item.membershipId,
            scope: item,
            at,
          }),
        ),
      )
    ).flat();
    const qualificationProjections = (
      await Promise.all(
        memberships.map((item) =>
          this.findQualificationProjections({
            membershipId: item.membershipId,
            scope: item,
            at,
          }),
        ),
      )
    ).flat();
    return {
      user: foundUser,
      clinicMemberships: memberships,
      roleAssignments,
      qualificationProjections,
    };
  }
}
