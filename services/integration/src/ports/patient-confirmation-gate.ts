import type { PatientConfirmationAuditRepository } from "./patient-confirmation-audit-repository.js";
import type {
  PatientConfirmationAppointmentAttachInput,
  PatientConfirmationAppointmentBindingInput,
  PatientConfirmationBoundEncounterLookupInput,
  PatientConfirmationEncounterAttachInput,
  PatientConfirmationEncounterBindingInput,
  PatientConfirmationIssueInput,
  PatientConfirmationReceipt,
} from "../domain/patient-confirmation.js";

export interface PatientConfirmationGate {
  /** The callback and both repositories MUST share one database transaction. */
  withAuditTransaction?<T>(
    work: (
      gate: PatientConfirmationGate,
      audit: PatientConfirmationAuditRepository,
    ) => Promise<T>,
  ): Promise<T>;
  readConfirmationRequest?(
    input: Omit<PatientConfirmationIssueInput, "confirmationId">,
  ): Promise<PatientConfirmationReceipt | undefined>;
  readEncounterRequest?(
    input: PatientConfirmationEncounterBindingInput,
  ): Promise<{ encounterId: string | null }>;

  issue(
    input: PatientConfirmationIssueInput,
  ): Promise<PatientConfirmationReceipt>;
  bindToEncounter(
    input: PatientConfirmationEncounterBindingInput,
  ): Promise<void>;
  attachBoundEncounter(
    input: PatientConfirmationEncounterAttachInput,
  ): Promise<void>;
  findBoundEncounter(
    input: PatientConfirmationBoundEncounterLookupInput,
  ): Promise<boolean>;
  bindToAppointment?(
    input: PatientConfirmationAppointmentBindingInput,
  ): Promise<void>;
  attachBoundAppointment?(
    input: PatientConfirmationAppointmentAttachInput,
  ): Promise<void>;
}
