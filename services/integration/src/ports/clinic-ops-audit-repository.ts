export type ClinicOpsAuditAction =
  "DEVICE_MAP_READ" | "DEVICE_MAP_WRITE" | "PRINT_RETRY" | "BARCODE_SCAN";

export type ClinicOpsAuditOutcome = "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface ClinicOpsAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: ClinicOpsAuditAction;
  outcome: ClinicOpsAuditOutcome;
  jobId?: string;
  scanId?: string;
  operationId?: string;
  failureCode?: string;
}

export interface ClinicOpsAuditRepository {
  append(input: ClinicOpsAuditInput): Promise<void>;
}
