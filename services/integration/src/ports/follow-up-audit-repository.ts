import type { ClinicRole } from "../domain/authorization-actions.js";
import type { RequestContext } from "../domain/patient.js";

export type FollowUpAuditAction =
  | "FOLLOW_UP_LIST"
  | "FOLLOW_UP_CREATE"
  | "FOLLOW_UP_COMPLETE"
  | "FOLLOW_UP_CANCEL";

export type FollowUpAuditOutcome = "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface FollowUpAuditInput {
  context: RequestContext;
  actorId: string;
  actorRole: ClinicRole;
  correlationId: string;
  action: FollowUpAuditAction;
  outcome: FollowUpAuditOutcome;
  patientId?: string;
  encounterId?: string;
  followUpId?: string;
  idempotencyKey?: string;
  failureCode?: string;
}

export interface FollowUpAuditRepository {
  append(input: FollowUpAuditInput): Promise<void>;
}
