import type { ClinicRole } from "../domain/authorization-actions.js";

export type StopWriteAuditAction =
  | "STOP_WRITE_LATCHED"
  | "STOP_WRITE_TRANSITIONED_TO_READ_ONLY"
  | "STOP_WRITE_RELEASED"
  | "PAPER_RECONCILIATION_RECORDED"
  | "PAPER_RECONCILIATION_SIGNED_OFF"
  | "PAPER_RECONCILIATION_RESOLVED";

export interface StopWriteAuditEntry {
  id?: string;
  tenantId: string;
  clinicId: string;
  action: StopWriteAuditAction;
  actorId: string;
  actorRole: ClinicRole | string;
  actorName: string;
  correlationId: string;
  details?: Record<string, unknown> | undefined;
  occurredAt: string;
}

export interface StopWriteAuditRepository {
  append(entry: StopWriteAuditEntry): Promise<void>;
  list?(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<readonly StopWriteAuditEntry[]>;
}
