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

export interface PatientConfirmationAuditInput {
  context: RequestContext;
  patientId: string;
  actorId: string;
  actorRole: string;
  confirmationId: string;
  correlationId: string;
}

export interface PatientConfirmationEncounterBindingAuditInput extends PatientConfirmationAuditInput {
  encounterIdempotencyKey: string;
}
