import { randomUUID } from "node:crypto";
import type {
  AcceptStaffInvitationInput,
  AcceptedStaffInvitation,
  ConfirmTotpEnrollmentInput,
  CreateStaffInvitationInput,
  IssueStaffInvitationInput,
  RegisterStaffSessionInput,
  RevokeStaffSessionInput,
  RevokeStaffInvitationInput,
  StartTotpEnrollmentInput,
  StaffIdentityLifecycleRepository,
  StaffInvitationRecord,
  StaffSessionRecord,
  StaffTotpRecord,
  UpsertPendingTotpInput,
} from "../ports/staff-identity-lifecycle-repository.js";
import {
  StaffIdentityAuditWriteError,
  StaffInvitationConflictError,
} from "../ports/staff-identity-lifecycle-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresWorkspaceAccessAuditRepository } from "./workspace-access-audit-repository.js";

function mapInvitation(row: Record<string, unknown>): StaffInvitationRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    email: String(row.email),
    role: String(row.role),
    invitationTokenHash: String(row.invitation_token_hash),
    status: String(row.status),
    invitedBy: String(row.invited_by),
    createdAt: new Date(row.created_at as string),
    expiresAt: new Date(row.expires_at as string),
    acceptedAt: row.accepted_at ? new Date(row.accepted_at as string) : null,
    acceptedSubject: (row.accepted_subject as string | null) ?? null,
  };
}

function mapSession(row: Record<string, unknown>): StaffSessionRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    subjectId: String(row.subject_id),
    identitySessionHash: String(row.identity_session_hash),
    issuedAt: new Date(row.issued_at as string),
    expiresAt: new Date(row.expires_at as string),
    mfaVerifiedAt: row.mfa_verified_at
      ? new Date(row.mfa_verified_at as string)
      : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at as string) : null,
    revokedReason: (row.revoked_reason as string | null) ?? null,
    revokedBy: (row.revoked_by as string | null) ?? null,
  };
}

function mapTotp(row: Record<string, unknown>): StaffTotpRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    clinicId: String(row.clinic_id),
    subjectId: String(row.subject_id),
    sealedSecret: {
      ciphertext: Buffer.from(row.secret_ciphertext as Buffer),
      iv: Buffer.from(row.secret_iv as Buffer),
      authTag: Buffer.from(row.secret_auth_tag as Buffer),
    },
    status: String(row.status),
    createdAt: new Date(row.created_at as string),
    confirmedAt: row.confirmed_at ? new Date(row.confirmed_at as string) : null,
    lastVerifiedAt: row.last_verified_at
      ? new Date(row.last_verified_at as string)
      : null,
  };
}

/**
 * Postgres adapter for the staff identity lifecycle port. Only token hashes
 * and AES-GCM sealed TOTP material are persisted; raw tokens and plaintext
 * shared secrets never reach this class.
 */
export class PostgresStaffIdentityLifecycleRepository implements StaffIdentityLifecycleRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async issueInvitation(
    input: IssueStaffInvitationInput,
  ): Promise<StaffInvitationRecord> {
    return this.database.transaction(async (transaction) => {
      const invitation = await this.insertInvitation(transaction, input);
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "STAFF_INVITATION_ISSUED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.invitedBy,
          actorRole: "CLINIC_ADMIN",
          subjectRef: invitation.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return invitation;
    });
  }

  private async insertInvitation(
    executor: SqlExecutor,
    input: CreateStaffInvitationInput,
  ): Promise<StaffInvitationRecord> {
    const result = await executor.query(
      `INSERT INTO staff_invitation (
        id, tenant_id, clinic_id, email, role, invitation_token_hash,
        invited_by, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        input.email,
        input.role,
        input.invitationTokenHash,
        input.invitedBy,
        input.expiresAt.toISOString(),
      ],
    );
    return mapInvitation(result.rows[0] as Record<string, unknown>);
  }

  async findInvitationByTokenHash(input: {
    tenantId: string;
    clinicId: string;
    tokenHash: string;
  }): Promise<StaffInvitationRecord | undefined> {
    const result = await this.database.query(
      `SELECT * FROM staff_invitation
       WHERE tenant_id = $1 AND clinic_id = $2 AND invitation_token_hash = $3`,
      [input.tenantId, input.clinicId, input.tokenHash],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapInvitation(row) : undefined;
  }

  async revokeInvitationWithAudit(
    input: RevokeStaffInvitationInput,
  ): Promise<StaffInvitationRecord> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<Record<string, unknown>>(
        `UPDATE staff_invitation SET status = 'REVOKED'
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
           AND status = 'PENDING'
         RETURNING *`,
        [input.invitationId, input.tenantId, input.clinicId],
      );
      const row = result.rows[0];
      if (!row) throw new StaffInvitationConflictError();
      const invitation = mapInvitation(row);
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "STAFF_INVITATION_REVOKED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.revokedBy,
          actorRole: "CLINIC_ADMIN",
          subjectRef: invitation.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return invitation;
    });
  }

  async acceptInvitation(
    input: AcceptStaffInvitationInput,
  ): Promise<AcceptedStaffInvitation> {
    return this.database.transaction(async (transaction) => {
      const invitationResult = await transaction.query<Record<string, unknown>>(
        `SELECT * FROM staff_invitation
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
         FOR UPDATE`,
        [input.invitationId, input.tenantId, input.clinicId],
      );
      const invitationRow = invitationResult.rows[0];
      if (
        !invitationRow ||
        invitationRow.status !== "PENDING" ||
        new Date(invitationRow.expires_at as string).getTime() <=
          input.acceptedAt.getTime()
      ) {
        throw new StaffInvitationConflictError();
      }

      await transaction.query(
        `INSERT INTO identity_user (id, issuer, subject)
         VALUES ($1, $2, $3)
         ON CONFLICT (issuer, subject) DO NOTHING`,
        [randomUUID(), input.issuer, input.subject],
      );
      const userResult = await transaction.query<{
        id: string;
        status: string;
      }>(
        `SELECT id, status FROM identity_user
         WHERE issuer = $1 AND subject = $2 FOR UPDATE`,
        [input.issuer, input.subject],
      );
      const user = userResult.rows[0];
      if (!user || user.status !== "ACTIVE") {
        throw new Error("IDENTITY_USER_NOT_ACTIVE");
      }

      await transaction.query(
        `INSERT INTO identity_clinic_membership (
           id, user_id, tenant_id, clinic_id, effective_from
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, tenant_id, clinic_id) DO NOTHING`,
        [
          randomUUID(),
          user.id,
          input.tenantId,
          input.clinicId,
          input.acceptedAt.toISOString(),
        ],
      );
      const membershipResult = await transaction.query<{
        id: string;
        status: string;
      }>(
        `SELECT id, status FROM identity_clinic_membership
         WHERE user_id = $1 AND tenant_id = $2 AND clinic_id = $3
         FOR UPDATE`,
        [user.id, input.tenantId, input.clinicId],
      );
      const membership = membershipResult.rows[0];
      if (!membership || membership.status !== "ACTIVE") {
        throw new Error("IDENTITY_MEMBERSHIP_NOT_ACTIVE");
      }

      await transaction.query(
        `INSERT INTO identity_role_assignment (
           id, membership_id, tenant_id, clinic_id, role, effective_from
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (membership_id, role) DO NOTHING`,
        [
          randomUUID(),
          membership.id,
          input.tenantId,
          input.clinicId,
          String(invitationRow.role),
          input.acceptedAt.toISOString(),
        ],
      );
      const roleResult = await transaction.query<{
        id: string;
        status: string;
      }>(
        `SELECT id, status FROM identity_role_assignment
         WHERE membership_id = $1 AND role = $2 FOR UPDATE`,
        [membership.id, String(invitationRow.role)],
      );
      const role = roleResult.rows[0];
      if (!role || role.status !== "ACTIVE") {
        throw new Error("IDENTITY_ROLE_NOT_ACTIVE");
      }

      const acceptedResult = await transaction.query<Record<string, unknown>>(
        `UPDATE staff_invitation
         SET status = 'ACCEPTED', accepted_at = $2,
             accepted_issuer = $3, accepted_subject = $4
         WHERE id = $1 AND status = 'PENDING'
         RETURNING *`,
        [
          input.invitationId,
          input.acceptedAt.toISOString(),
          input.issuer,
          input.subject,
        ],
      );
      const acceptedRow = acceptedResult.rows[0];
      if (!acceptedRow) {
        throw new Error("INVITATION_NOT_PENDING");
      }

      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "STAFF_INVITATION_ACCEPTED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: user.id,
          actorRole: String(invitationRow.role),
          subjectRef: input.invitationId,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }

      return {
        invitation: mapInvitation(acceptedRow),
        userId: user.id,
        membershipId: membership.id,
        roleAssignmentId: role.id,
      };
    });
  }

  async registerSession(
    input: RegisterStaffSessionInput,
  ): Promise<StaffSessionRecord> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<Record<string, unknown>>(
        `INSERT INTO staff_session (
          id, tenant_id, clinic_id, subject_id, identity_session_hash,
          resume_token_hash, issued_at, expires_at, mfa_verified_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (tenant_id, clinic_id, identity_session_hash)
        DO UPDATE SET
          issued_at = EXCLUDED.issued_at,
          expires_at = EXCLUDED.expires_at,
          mfa_verified_at = EXCLUDED.mfa_verified_at,
          resume_token_hash = EXCLUDED.resume_token_hash
        RETURNING *`,
        [
          randomUUID(),
          input.tenantId,
          input.clinicId,
          input.subjectId,
          input.identitySessionHash,
          input.resumeTokenHash ?? null,
          input.issuedAt.toISOString(),
          input.expiresAt.toISOString(),
          input.mfaVerifiedAt?.toISOString() ?? null,
        ],
      );
      const session = mapSession(result.rows[0] as Record<string, unknown>);
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "SESSION_ISSUED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.subjectId,
          actorRole: "SELF",
          subjectRef: session.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return session;
    });
  }

  async findSessionByIdentitySessionHash(input: {
    tenantId: string;
    clinicId: string;
    identitySessionHash: string;
  }): Promise<StaffSessionRecord | undefined> {
    const result = await this.database.query(
      `SELECT * FROM staff_session
       WHERE tenant_id = $1 AND clinic_id = $2 AND identity_session_hash = $3`,
      [input.tenantId, input.clinicId, input.identitySessionHash],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSession(row) : undefined;
  }

  async findSessionByResumeTokenHash(input: {
    tenantId: string;
    clinicId: string;
    resumeTokenHash: string;
  }): Promise<StaffSessionRecord | undefined> {
    const result = await this.database.query(
      `SELECT * FROM staff_session
       WHERE tenant_id = $1 AND clinic_id = $2 AND resume_token_hash = $3`,
      [input.tenantId, input.clinicId, input.resumeTokenHash],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSession(row) : undefined;
  }

  async findSessionById(input: {
    id: string;
    tenantId: string;
    clinicId: string;
  }): Promise<StaffSessionRecord | undefined> {
    const result = await this.database.query(
      `SELECT * FROM staff_session
       WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3`,
      [input.id, input.tenantId, input.clinicId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSession(row) : undefined;
  }

  async revokeSessionWithAudit(
    input: RevokeStaffSessionInput,
  ): Promise<StaffSessionRecord> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<Record<string, unknown>>(
        `UPDATE staff_session
         SET revoked_at = $4, revoked_reason = $5, revoked_by = $6
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
           AND revoked_at IS NULL
         RETURNING *`,
        [
          input.sessionId,
          input.tenantId,
          input.clinicId,
          input.revokedAt.toISOString(),
          input.reason,
          input.revokedBy,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("SESSION_NOT_ACTIVE");
      const session = mapSession(row);
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "SESSION_REVOKED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.revokedBy,
          actorRole: "CLINIC_ADMIN",
          subjectRef: session.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return session;
    });
  }

  async startTotpEnrollment(
    input: StartTotpEnrollmentInput,
  ): Promise<StaffTotpRecord> {
    return this.database.transaction(async (transaction) => {
      const enrollment = await this.upsertPendingTotpEnrollment(
        transaction,
        input,
      );
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "MFA_TOTP_ENROLLMENT_STARTED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.subjectId,
          actorRole: "SELF",
          subjectRef: enrollment.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return enrollment;
    });
  }

  private async upsertPendingTotpEnrollment(
    executor: SqlExecutor,
    input: UpsertPendingTotpInput,
  ): Promise<StaffTotpRecord> {
    const result = await executor.query(
      `INSERT INTO staff_mfa_totp (
        id, tenant_id, clinic_id, subject_id,
        secret_ciphertext, secret_iv, secret_auth_tag, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING_CONFIRMATION')
      ON CONFLICT (tenant_id, clinic_id, subject_id, status)
        WHERE status = 'PENDING_CONFIRMATION'
      DO UPDATE SET
        secret_ciphertext = EXCLUDED.secret_ciphertext,
        secret_iv = EXCLUDED.secret_iv,
        secret_auth_tag = EXCLUDED.secret_auth_tag,
        created_at = CURRENT_TIMESTAMP
      RETURNING *`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        input.subjectId,
        input.sealedSecret.ciphertext,
        input.sealedSecret.iv,
        input.sealedSecret.authTag,
      ],
    );
    return mapTotp(result.rows[0] as Record<string, unknown>);
  }

  async confirmTotpEnrollmentWithAudit(
    input: ConfirmTotpEnrollmentInput,
  ): Promise<StaffTotpRecord> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<Record<string, unknown>>(
        `UPDATE staff_mfa_totp
         SET status = 'CONFIRMED', confirmed_at = $5, last_verified_at = $5
         WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
           AND subject_id = $4 AND status = 'PENDING_CONFIRMATION'
         RETURNING *`,
        [
          input.enrollmentId,
          input.tenantId,
          input.clinicId,
          input.subjectId,
          input.confirmedAt.toISOString(),
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("TOTP_ENROLLMENT_NOT_PENDING");
      const enrollment = mapTotp(row);
      try {
        await new PostgresWorkspaceAccessAuditRepository(
          transaction,
        ).recordIdentityLifecycleEvent({
          eventType: "MFA_TOTP_CONFIRMED",
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.subjectId,
          actorRole: "SELF",
          subjectRef: enrollment.id,
          correlationId: input.correlationId,
        });
      } catch {
        throw new StaffIdentityAuditWriteError();
      }
      return enrollment;
    });
  }

  private async findTotpEnrollmentByStatus(
    input: {
      tenantId: string;
      clinicId: string;
      subjectId: string;
    },
    status: "PENDING_CONFIRMATION" | "CONFIRMED",
  ): Promise<StaffTotpRecord | undefined> {
    const result = await this.database.query(
      `SELECT * FROM staff_mfa_totp
       WHERE tenant_id = $1 AND clinic_id = $2 AND subject_id = $3
         AND status = $4
       ORDER BY created_at DESC
       LIMIT 1`,
      [input.tenantId, input.clinicId, input.subjectId, status],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapTotp(row) : undefined;
  }

  findPendingTotpEnrollment(input: {
    tenantId: string;
    clinicId: string;
    subjectId: string;
  }): Promise<StaffTotpRecord | undefined> {
    return this.findTotpEnrollmentByStatus(input, "PENDING_CONFIRMATION");
  }

  findConfirmedTotpEnrollment(input: {
    tenantId: string;
    clinicId: string;
    subjectId: string;
  }): Promise<StaffTotpRecord | undefined> {
    return this.findTotpEnrollmentByStatus(input, "CONFIRMED");
  }
}
