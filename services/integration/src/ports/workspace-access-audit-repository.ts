import type { DoctorWorkspaceReadInput } from "../domain/doctor-workspace.js";

export interface WorkspaceAccessAuditRepository {
  recordPatientHistoryRead(input: DoctorWorkspaceReadInput): Promise<void>;
}
