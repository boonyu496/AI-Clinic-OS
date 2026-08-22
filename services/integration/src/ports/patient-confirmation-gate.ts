import type {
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
}
