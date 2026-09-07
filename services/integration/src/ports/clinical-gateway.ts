import type { DoctorWorkspace } from "../domain/doctor-workspace.js";
import type {
  EncounterSummary,
  MinimalPatientInput,
  PatientCandidate,
  PatientSearchCriteria,
  RequestContext,
} from "../domain/patient.js";

export interface ClinicalGateway {
  checkReady(): Promise<void>;
  searchPatientCandidates(
    context: RequestContext,
    criteria: PatientSearchCriteria,
  ): Promise<PatientCandidate[]>;
  getPatientCandidate(
    context: RequestContext,
    patientId: string,
  ): Promise<PatientCandidate>;
  registerPatient(
    context: RequestContext,
    input: MinimalPatientInput,
    idempotencyKey: string,
  ): Promise<PatientCandidate>;
  startEncounter(
    context: RequestContext,
    patientId: string,
    idempotencyKey: string,
  ): Promise<EncounterSummary>;
  getEncounter(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterSummary>;
  getDoctorWorkspace(
    context: RequestContext,
    encounterId: string,
  ): Promise<DoctorWorkspace>;
}
