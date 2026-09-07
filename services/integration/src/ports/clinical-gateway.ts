import type { DoctorWorkspace } from "../domain/doctor-workspace.js";
import type {
  EncounterSummary,
  MinimalPatientInput,
  PatientCandidate,
  PatientSearchCriteria,
  RequestContext,
} from "../domain/patient.js";
import type { PrescriptionLineInput } from "../domain/prescription.js";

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
  syncFormalNote?(input: FormalNoteSyncInput): Promise<FormalNoteSyncResult>;
  syncFormalMedicationRequest?(
    input: FormalMedicationRequestSyncInput,
  ): Promise<FormalMedicationRequestSyncResult>;
  syncMedicationDispense?(
    input: MedicationDispenseSyncInput,
  ): Promise<MedicationDispenseSyncResult>;
  queryMedicationDispense?(
    input: MedicationDispenseQueryInput,
  ): Promise<MedicationDispenseSyncResult | undefined>;
}

export interface FormalNoteSyncInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  revisionNo: number;
  action: "CONFIRM" | "AMEND" | "ENTERED_IN_ERROR";
  note: {
    subjective?: string | undefined;
    objective?: string | undefined;
    assessment?: string | undefined;
    plan?: string | undefined;
  };
  reasonCode?: string | undefined;
  reasonDetail?: string | undefined;
  idempotencyReference: string;
}

export interface FormalNoteSyncResult {
  documentReferenceId: string;
  status: "current" | "entered-in-error";
  docStatus: "final" | "amended" | "entered-in-error";
}

export interface FormalMedicationRequestSyncInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  lines: readonly PrescriptionLineInput[];
  idempotencyReference: string;
}

export interface FormalMedicationRequestSyncResult {
  medicationRequestIds: string[];
}

export interface MedicationDispenseSyncInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  authorId: string;
  operation: "DEDUCT" | "RETURN";
  medicationRequestIds: readonly string[];
  sourceEventId: string;
  erpDocumentId: string;
  idempotencyReference: string;
}

export interface MedicationDispenseQueryInput {
  context: RequestContext;
  sourceEventId: string;
  idempotencyReference: string;
}

export interface MedicationDispenseSyncResult {
  medicationDispenseId: string;
}
