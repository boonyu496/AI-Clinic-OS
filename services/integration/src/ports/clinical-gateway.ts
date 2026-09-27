import type { DoctorWorkspace } from "../domain/doctor-workspace.js";
import type {
  AppointmentCreateCommand,
  AppointmentListQuery,
  AppointmentSummary,
  AppointmentTransitionCommand,
} from "../domain/appointment.js";
import type {
  FollowUpCreateCommand,
  FollowUpListQuery,
  FollowUpSummary,
  FollowUpTransitionCommand,
} from "../domain/follow-up.js";
import type {
  EncounterSummary,
  MinimalPatientInput,
  PatientCandidate,
  PatientSearchCriteria,
  RequestContext,
} from "../domain/patient.js";
import type { PrescriptionLineInput } from "../domain/prescription.js";

export interface ClinicalGateway {
  findStartedEncounter?(
    context: RequestContext,
    patientId: string,
    idempotencyKey: string,
  ): Promise<EncounterSummary | undefined>;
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
  getEncounterLifecycle?(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterLifecycle>;
  completeEncounter?(
    input: CompleteEncounterInput,
  ): Promise<CompletedEncounter>;
  findCompletedEncounterByIdempotencyReference?(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<CompletedEncounter | undefined>;
  listAppointments?(
    context: RequestContext,
    query: AppointmentListQuery,
  ): Promise<AppointmentSummary[]>;
  createAppointment?(
    input: AppointmentCreateCommand,
  ): Promise<AppointmentSummary>;
  getAppointment?(
    context: RequestContext,
    appointmentId: string,
  ): Promise<AppointmentSummary>;
  transitionAppointment?(
    input: AppointmentTransitionCommand,
  ): Promise<AppointmentSummary>;
  listFollowUps?(
    context: RequestContext,
    query: FollowUpListQuery,
  ): Promise<FollowUpSummary[]>;
  createFollowUp?(input: FollowUpCreateCommand): Promise<FollowUpSummary>;
  getFollowUp?(
    context: RequestContext,
    followUpId: string,
  ): Promise<FollowUpSummary>;
  transitionFollowUp?(
    input: FollowUpTransitionCommand,
  ): Promise<FollowUpSummary>;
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

export interface EncounterLifecycle {
  id: string;
  patientId: string;
  status: "in-progress" | "finished";
  startedAt: string;
  endedAt?: string;
  version: string;
}

export interface CompleteEncounterInput {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  completedAt: string;
  idempotencyReference: string;
}

export interface CompletedEncounter {
  id: string;
  patientId: string;
  status: "finished";
  startedAt: string;
  endedAt: string;
  version: string;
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
  lines?: readonly PrescriptionLineInput[] | undefined;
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
