import type { DoctorWorkspaceReadInput } from "../domain/doctor-workspace.js";

export interface AuthenticationAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
}

export interface IdentityLifecycleAuditInput extends AuthenticationAuditInput {
  eventType:
    | "STAFF_INVITATION_ISSUED"
    | "STAFF_INVITATION_ACCEPTED"
    | "STAFF_INVITATION_REVOKED"
    | "MFA_TOTP_ENROLLMENT_STARTED"
    | "MFA_TOTP_CONFIRMED"
    | "SESSION_ISSUED"
    | "SESSION_REVOKED"
    | "CLINIC_ONBOARDED"
    | "QUALIFICATION_VERIFIED"
    | "CREDENTIAL_ROTATED";
  subjectRef: string;
}

export interface WorkspaceAccessAuditRepository {
  recordPatientHistoryRead(input: DoctorWorkspaceReadInput): Promise<void>;
  recordAuthenticationEvent(input: AuthenticationAuditInput): Promise<void>;
  recordIdentityLifecycleEvent(
    input: IdentityLifecycleAuditInput,
  ): Promise<void>;
}
