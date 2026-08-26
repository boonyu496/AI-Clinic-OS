import type {
  AllergyIntoleranceInput,
  AllergyIntoleranceRecord,
  VitalSignInput,
  VitalSignRecord,
} from "../domain/clinical-record.js";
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
  recordVitalSign(
    context: RequestContext,
    input: VitalSignInput,
    idempotencyKey: string,
  ): Promise<VitalSignRecord>;
  listPatientAllergies(
    context: RequestContext,
    patientId: string,
  ): Promise<AllergyIntoleranceRecord[]>;
  recordAllergy(
    context: RequestContext,
    input: AllergyIntoleranceInput,
    idempotencyKey: string,
  ): Promise<AllergyIntoleranceRecord>;
}
