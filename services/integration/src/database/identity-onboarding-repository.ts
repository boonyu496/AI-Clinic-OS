import { randomUUID } from "node:crypto";
import type { ClinicRole } from "../domain/authorization-actions.js";
import {
  evaluateClinicOnboarding,
  evaluateCredentialRotation,
  evaluateQualificationActivation,
  expectedQualificationForRole,
  type ClinicOnboardingPlan,
} from "../domain/identity-access.js";
import type {
  IdentityOnboardingRepository,
  OnboardedClinic,
  OnboardedClinicStaff,
  RotateCredentialInput,
  RotatedCredential,
  VerifiedStaffQualification,
  VerifyStaffQualificationInput,
} from "../ports/identity-onboarding-repository.js";
import {
  IdentityOnboardingAuditWriteError,
  IdentityOnboardingConflictError,
} from "../ports/identity-onboarding-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresWorkspaceAccessAuditRepository } from "./workspace-access-audit-repository.js";

export class PostgresIdentityOnboardingRepository implements IdentityOnboardingRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async clinicHasMembers(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<boolean> {
    const result = await this.database.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM identity_clinic_membership
         WHERE tenant_id = $1 AND clinic_id = $2
           AND status = 'ACTIVE'
       ) AS present`,
      [scope.tenantId, scope.clinicId],
    );
    return Boolean(result.rows[0]?.present);
  }

  async findLatestCredentialVersion(
    kind: RotateCredentialInput["kind"],
  ): Promise<number> {
    const result = await this.database.query<{ to_version: number }>(
      `SELECT to_version FROM identity_credential_rotation_event
       WHERE credential_kind = $1
       ORDER BY to_version DESC, created_at DESC
       LIMIT 1`,
      [kind],
    );
    return result.rows[0]?.to_version ?? 0;
  }

  async onboardClinic(input: {
    plan: ClinicOnboardingPlan;
    actorId: string;
    correlationId: string;
    at: Date;
  }): Promise<OnboardedClinic> {
    return this.database.transaction(async (transaction) => {
      const already = await transaction.query<{ present: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM identity_clinic_membership
           WHERE tenant_id = $1 AND clinic_id = $2
         ) AS present`,
        [input.plan.tenantId, input.plan.clinicId],
      );
      const evaluation = evaluateClinicOnboarding({
        tenantId: input.plan.tenantId,
        clinicId: input.plan.clinicId,
        staff: input.plan.staff,
        grantClinicAdminToPhysician: input.plan.grantClinicAdminToPhysician,
        clinicAlreadyOnboarded: Boolean(already.rows[0]?.present),
      });
      if (evaluation.outcome !== "ACCEPTABLE") {
        throw new IdentityOnboardingConflictError(evaluation.reason);
      }

      const staff: OnboardedClinicStaff[] = [];
      for (const member of evaluation.plan.staff) {
        await transaction.query(
          `INSERT INTO identity_user (id, issuer, subject)
           VALUES ($1, $2, $3)
           ON CONFLICT (issuer, subject) DO NOTHING`,
          [randomUUID(), member.issuer, member.subject],
        );
        const user = await transaction.query<{ id: string; status: string }>(
          `SELECT id, status FROM identity_user
           WHERE issuer = $1 AND subject = $2 FOR UPDATE`,
          [member.issuer, member.subject],
        );
        const userRow = user.rows[0];
        if (!userRow || userRow.status !== "ACTIVE") {
          throw new IdentityOnboardingConflictError("IDENTITY_ANCHOR_MISSING");
        }

        await transaction.query(
          `INSERT INTO identity_clinic_membership (
             id, user_id, tenant_id, clinic_id, effective_from
           ) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, tenant_id, clinic_id) DO NOTHING`,
          [
            randomUUID(),
            userRow.id,
            evaluation.plan.tenantId,
            evaluation.plan.clinicId,
            input.at.toISOString(),
          ],
        );
        const membership = await transaction.query<{
          id: string;
          status: string;
        }>(
          `SELECT id, status FROM identity_clinic_membership
           WHERE user_id = $1 AND tenant_id = $2 AND clinic_id = $3
           FOR UPDATE`,
          [userRow.id, evaluation.plan.tenantId, evaluation.plan.clinicId],
        );
        const membershipRow = membership.rows[0];
        if (!membershipRow || membershipRow.status !== "ACTIVE") {
          throw new IdentityOnboardingConflictError("MEMBERSHIP_INACTIVE");
        }

        const roles: ClinicRole[] = [member.role];
        if (
          member.role === "DOCTOR" &&
          evaluation.plan.grantClinicAdminToPhysician
        ) {
          roles.push("CLINIC_ADMIN");
        }
        for (const role of roles) {
          await transaction.query(
            `INSERT INTO identity_role_assignment (
               id, membership_id, tenant_id, clinic_id, role, effective_from
             ) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (membership_id, role) DO NOTHING`,
            [
              randomUUID(),
              membershipRow.id,
              evaluation.plan.tenantId,
              evaluation.plan.clinicId,
              role,
              input.at.toISOString(),
            ],
          );
        }

        const qualificationType = expectedQualificationForRole(member.role);
        await transaction.query(
          `INSERT INTO identity_qualification_projection (
             id, membership_id, tenant_id, clinic_id, qualification_type,
             status, practitioner_reference, effective_from
           ) VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7)`,
          [
            randomUUID(),
            membershipRow.id,
            evaluation.plan.tenantId,
            evaluation.plan.clinicId,
            qualificationType,
            member.practitionerReference,
            input.at.toISOString(),
          ],
        );

        staff.push({
          userId: userRow.id,
          membershipId: membershipRow.id,
          role: member.role,
          qualificationType,
        });
      }

      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "CLINIC_ONBOARDED",
          tenantId: evaluation.plan.tenantId,
          clinicId: evaluation.plan.clinicId,
          actorId: input.actorId,
          actorRole: "DOCTOR",
          subjectRef: evaluation.plan.clinicId,
          correlationId: input.correlationId,
        });
      } catch {
        throw new IdentityOnboardingAuditWriteError();
      }

      return {
        tenantId: evaluation.plan.tenantId,
        clinicId: evaluation.plan.clinicId,
        staff,
      };
    });
  }

  async verifyQualification(
    input: VerifyStaffQualificationInput,
  ): Promise<VerifiedStaffQualification> {
    return this.database.transaction(async (transaction) => {
      const target = await transaction.query<{
        membership_id: string;
        role: string;
        qualification_id: string | null;
        qualification_status: string | null;
      }>(
        `SELECT m.id AS membership_id, r.role, q.id AS qualification_id,
                q.status AS qualification_status
         FROM identity_clinic_membership m
         JOIN identity_role_assignment r
           ON r.membership_id = m.id
          AND r.tenant_id = m.tenant_id
          AND r.clinic_id = m.clinic_id
          AND r.status = 'ACTIVE'
          AND r.role IN ('DOCTOR', 'NURSE')
         LEFT JOIN identity_qualification_projection q
           ON q.membership_id = m.id
          AND q.qualification_type = $4
         WHERE m.user_id = $1
           AND m.tenant_id = $2
           AND m.clinic_id = $3
           AND m.status = 'ACTIVE'
         FOR UPDATE OF m`,
        [
          input.targetUserId,
          input.tenantId,
          input.clinicId,
          input.requestedType,
        ],
      );
      const row = target.rows[0];
      if (!row) {
        throw new IdentityOnboardingConflictError("MEMBERSHIP_INACTIVE");
      }

      const evaluation = evaluateQualificationActivation({
        actorRoles: input.actorRoles,
        actorHasPhysician: input.actorHasPhysician,
        targetRole: row.role as ClinicRole,
        requestedType: input.requestedType,
        practitionerReference: input.practitionerReference,
        alreadyActive: row.qualification_status === "ACTIVE",
      });
      if (evaluation.outcome !== "ACCEPTABLE") {
        throw new IdentityOnboardingConflictError(evaluation.reason);
      }

      const qualificationId = row.qualification_id ?? randomUUID();
      if (row.qualification_id) {
        await transaction.query(
          `UPDATE identity_qualification_projection
           SET status = 'ACTIVE',
               practitioner_reference = $2,
               effective_from = $3,
               qualification_version = qualification_version + 1
           WHERE id = $1`,
          [
            qualificationId,
            evaluation.practitionerReference,
            input.at.toISOString(),
          ],
        );
      } else {
        await transaction.query(
          `INSERT INTO identity_qualification_projection (
             id, membership_id, tenant_id, clinic_id, qualification_type,
             status, practitioner_reference, effective_from
           ) VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7)`,
          [
            qualificationId,
            row.membership_id,
            input.tenantId,
            input.clinicId,
            evaluation.type,
            evaluation.practitionerReference,
            input.at.toISOString(),
          ],
        );
      }

      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "QUALIFICATION_VERIFIED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.actorId,
          actorRole: input.actorRoles[0] ?? "CLINIC_ADMIN",
          subjectRef: input.targetUserId,
          correlationId: input.correlationId,
        });
      } catch {
        throw new IdentityOnboardingAuditWriteError();
      }

      return {
        qualificationId,
        membershipId: row.membership_id,
        type: evaluation.type,
        practitionerReference: evaluation.practitionerReference,
      };
    });
  }

  async rotateCredential(
    input: RotateCredentialInput,
  ): Promise<RotatedCredential> {
    return this.database.transaction(async (transaction) => {
      await transaction.query(
        `SELECT pg_advisory_xact_lock(
           hashtext('identity_credential_rotation'),
           hashtext($1)
         )`,
        [input.kind],
      );
      const current = await transaction.query<{ to_version: number }>(
        `SELECT to_version FROM identity_credential_rotation_event
         WHERE credential_kind = $1
         ORDER BY to_version DESC
         LIMIT 1`,
        [input.kind],
      );
      const currentVersion = current.rows[0]?.to_version ?? 0;
      const evaluation = evaluateCredentialRotation({
        kind: input.kind,
        currentVersion,
        nextVersion: input.nextVersion,
      });
      if (evaluation.outcome !== "ACCEPTABLE") {
        throw new IdentityOnboardingConflictError(evaluation.reason);
      }

      await transaction.query(
        `INSERT INTO identity_credential_rotation_event (
           id, tenant_id, clinic_id, credential_kind, from_version, to_version,
           actor_id, correlation_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          evaluation.kind,
          currentVersion,
          evaluation.nextVersion,
          input.actorId,
          input.correlationId,
        ],
      );

      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "CREDENTIAL_ROTATED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.actorId,
          actorRole: "CLINIC_ADMIN",
          subjectRef: evaluation.kind,
          correlationId: input.correlationId,
        });
      } catch {
        throw new IdentityOnboardingAuditWriteError();
      }

      return {
        kind: evaluation.kind,
        fromVersion: currentVersion,
        toVersion: evaluation.nextVersion,
      };
    });
  }
}
