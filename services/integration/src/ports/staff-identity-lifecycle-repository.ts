import type { SealedSecret } from "../domain/staff-identity-lifecycle.js";

export interface StaffInvitationRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  email: string;
  role: string;
  invitationTokenHash: string;
  status: string;
  invitedBy: string;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedSubject: string | null;
}

export interface StaffSessionRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  subjectId: string;
  identitySessionHash: string;
  issuedAt: Date;
  expiresAt: Date;
  mfaVerifiedAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
  revokedBy: string | null;
}

export interface StaffTotpRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  subjectId: string;
  sealedSecret: SealedSecret;
  status: string;
  createdAt: Date;
  confirmedAt: Date | null;
  lastVerifiedAt: Date | null;
}

export interface CreateStaffInvitationInput {
  tenantId: string;
  clinicId: string;
  email: string;
  role: string;
  invitationTokenHash: string;
  invitedBy: string;
  expiresAt: Date;
}

export interface IssueStaffInvitationInput extends CreateStaffInvitationInput {
  correlationId: string;
}

export interface AcceptStaffInvitationInput {
  invitationId: string;
  tenantId: string;
  clinicId: string;
  issuer: string;
  subject: string;
  acceptedAt: Date;
  correlationId: string;
}

export interface AcceptedStaffInvitation {
  invitation: StaffInvitationRecord;
  userId: string;
  membershipId: string;
  roleAssignmentId: string;
}

export class StaffIdentityAuditWriteError extends Error {
  constructor() {
    super("Identity lifecycle audit write failed.");
    this.name = "StaffIdentityAuditWriteError";
  }
}

/** A conditional lifecycle write lost a race or targeted a terminal state. */
export class StaffInvitationConflictError extends Error {
  constructor() {
    super("Invitation is no longer pending.");
    this.name = "StaffInvitationConflictError";
  }
}

export interface RevokeStaffInvitationInput {
  invitationId: string;
  tenantId: string;
  clinicId: string;
  revokedBy: string;
  correlationId: string;
}

export interface RegisterStaffSessionInput {
  tenantId: string;
  clinicId: string;
  subjectId: string;
  identitySessionHash: string;
  resumeTokenHash?: string;
  issuedAt: Date;
  expiresAt: Date;
  mfaVerifiedAt: Date | null;
  correlationId: string;
}

export interface RevokeStaffSessionInput {
  sessionId: string;
  tenantId: string;
  clinicId: string;
  revokedAt: Date;
  reason: string;
  revokedBy: string;
  correlationId: string;
}

export interface UpsertPendingTotpInput {
  tenantId: string;
  clinicId: string;
  subjectId: string;
  sealedSecret: SealedSecret;
}

export interface StartTotpEnrollmentInput extends UpsertPendingTotpInput {
  correlationId: string;
}

export interface ConfirmTotpEnrollmentInput {
  enrollmentId: string;
  tenantId: string;
  clinicId: string;
  subjectId: string;
  confirmedAt: Date;
  correlationId: string;
}

/**
 * Server-owned persistence for the staff identity lifecycle. Only token
 * hashes and sealed (encrypted) TOTP material are stored; raw tokens and
 * plaintext shared secrets never reach this port.
 */
export interface StaffIdentityLifecycleRepository {
  /** Persists the invitation and its audit event in one transaction. */
  issueInvitation(
    input: IssueStaffInvitationInput,
  ): Promise<StaffInvitationRecord>;

  findInvitationByTokenHash(input: {
    tenantId: string;
    clinicId: string;
    tokenHash: string;
  }): Promise<StaffInvitationRecord | undefined>;

  /** Provisions the verified subject and audit record atomically. */
  acceptInvitation(
    input: AcceptStaffInvitationInput,
  ): Promise<AcceptedStaffInvitation>;

  /** Changes PENDING to REVOKED and records audit in the same transaction. */
  revokeInvitationWithAudit(
    input: RevokeStaffInvitationInput,
  ): Promise<StaffInvitationRecord>;

  registerSession(
    input: RegisterStaffSessionInput,
  ): Promise<StaffSessionRecord>;

  findSessionByIdentitySessionHash(input: {
    tenantId: string;
    clinicId: string;
    identitySessionHash: string;
  }): Promise<StaffSessionRecord | undefined>;

  findSessionByResumeTokenHash(input: {
    tenantId: string;
    clinicId: string;
    resumeTokenHash: string;
  }): Promise<StaffSessionRecord | undefined>;

  findSessionById(input: {
    id: string;
    tenantId: string;
    clinicId: string;
  }): Promise<StaffSessionRecord | undefined>;

  revokeSessionWithAudit(
    input: RevokeStaffSessionInput,
  ): Promise<StaffSessionRecord>;

  startTotpEnrollment(
    input: StartTotpEnrollmentInput,
  ): Promise<StaffTotpRecord>;

  confirmTotpEnrollmentWithAudit(
    input: ConfirmTotpEnrollmentInput,
  ): Promise<StaffTotpRecord>;

  findPendingTotpEnrollment(input: {
    tenantId: string;
    clinicId: string;
    subjectId: string;
  }): Promise<StaffTotpRecord | undefined>;

  findConfirmedTotpEnrollment(input: {
    tenantId: string;
    clinicId: string;
    subjectId: string;
  }): Promise<StaffTotpRecord | undefined>;
}
