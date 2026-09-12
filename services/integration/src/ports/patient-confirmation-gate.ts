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
