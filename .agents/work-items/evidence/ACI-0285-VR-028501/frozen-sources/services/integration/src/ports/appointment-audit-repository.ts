import type { ClinicRole } from "../domain/authorization-actions.js";
import type { RequestContext } from "../domain/patient.js";

export type AppointmentAuditAction =
  | "APPOINTMENT_LIST"
  | "APPOINTMENT_CREATE"
  | "APPOINTMENT_ARRIVE"
  | "APPOINTMENT_CANCEL";

export type AppointmentAuditOutcome = "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface AppointmentAuditInput {
  context: RequestContext;
  actorId: string;
  actorRole: ClinicRole;
  correlationId: string;
  action: AppointmentAuditAction;
  outcome: AppointmentAuditOutcome;
  patientId?: string;
  appointmentId?: string;
  idempotencyKey?: string;
  failureCode?: string;
}

export interface AppointmentAuditRepository {
  append(input: AppointmentAuditInput): Promise<void>;
}
