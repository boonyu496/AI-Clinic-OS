import type { ClinicRole } from "./authorization-actions.js";
import type { RequestContext } from "./patient.js";

export interface PatientConfirmationReceipt {
  id: string;
  patientId: string;
  expiresAt: string;
}

export interface PatientConfirmationIssueInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  idempotencyKey: string;
  confirmationId: string;
}

export interface PatientConfirmationEncounterBindingInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  confirmationId: string;
  encounterIdempotencyKey: string;
}

export interface PatientConfirmationEncounterAttachInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  confirmationId: string;
  encounterId: string;
}

export interface PatientConfirmationAppointmentBindingInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  confirmationId: string;
  appointmentIdempotencyKey: string;
}

export interface PatientConfirmationAppointmentAttachInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  confirmationId: string;
  appointmentId: string;
}

export interface PatientConfirmationBoundEncounterLookupInput {
  context: RequestContext;
  patientId: string;
  encounterId: string;
}

export interface PatientConfirmationAuditInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  actorRole: ClinicRole;
  confirmationId: string;
  correlationId: string;
}

export interface PatientConfirmationEncounterBindingAuditInput extends PatientConfirmationAuditInput {
  encounterIdempotencyKey: string;
}

export interface PatientConfirmationAppointmentBindingAuditInput extends PatientConfirmationAuditInput {
  appointmentIdempotencyKey: string;
}
