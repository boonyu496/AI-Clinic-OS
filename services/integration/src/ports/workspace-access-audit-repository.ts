import type { DoctorWorkspaceReadInput } from "../domain/doctor-workspace.js";

export interface AuthenticationAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
}

export interface WorkspaceAccessAuditRepository {
  recordPatientHistoryRead(input: DoctorWorkspaceReadInput): Promise<void>;
  recordAuthenticationEvent(input: AuthenticationAuditInput): Promise<void>;
}
