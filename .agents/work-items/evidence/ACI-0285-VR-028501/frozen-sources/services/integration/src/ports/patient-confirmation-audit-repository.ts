import type {
  PatientConfirmationAppointmentBindingAuditInput,
  PatientConfirmationAuditInput,
  PatientConfirmationEncounterBindingAuditInput,
} from "../domain/patient-confirmation.js";

export interface PatientConfirmationAuditRepository {
  recordConfirmation(input: PatientConfirmationAuditInput): Promise<void>;
  recordEncounterBinding(
    input: PatientConfirmationEncounterBindingAuditInput,
  ): Promise<void>;
  recordAppointmentBinding?(
    input: PatientConfirmationAppointmentBindingAuditInput,
  ): Promise<void>;
}
