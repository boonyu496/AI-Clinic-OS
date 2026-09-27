import type {
  PatientConfirmationAppointmentBindingAuditInput,
  PatientConfirmationAuditInput,
  PatientConfirmationEncounterBindingAuditInput,
} from "../domain/patient-confirmation.js";

export interface PatientConfirmationAuditRepository {
  recordConfirmationReconciliation?(
    input: Omit<PatientConfirmationAuditInput, "confirmationId"> & {
      confirmationId?: string;
      idempotencyKey: string;
      result: "FOUND" | "ABSENT";
    },
  ): Promise<void>;

  recordEncounterReconciliation?(
    input: PatientConfirmationEncounterBindingAuditInput & {
      result: "FOUND" | "ABSENT";
      encounterId?: string;
    },
  ): Promise<void>;
  recordConfirmation(input: PatientConfirmationAuditInput): Promise<void>;
  recordEncounterBinding(
    input: PatientConfirmationEncounterBindingAuditInput,
  ): Promise<void>;
  recordAppointmentBinding?(
    input: PatientConfirmationAppointmentBindingAuditInput,
  ): Promise<void>;
}
