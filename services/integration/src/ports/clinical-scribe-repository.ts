import type {
  ClinicalScribeSession,
  RecordingConsentAttestation,
  RecordingTransitionAction,
} from "../domain/clinical-scribe.js";
import type { RequestContext } from "../domain/patient.js";

export interface ClinicalScribeActor {
  id: string;
  role: "DOCTOR" | "SYSTEM";
}

export interface ClinicalScribeDoctorActor extends ClinicalScribeActor {
  role: "DOCTOR";
}

export interface ClinicalScribeStartLookupInput {
  context: RequestContext;
  encounterId: string;
  idempotencyKey: string;
}

export interface CreateClinicalScribeSessionInput extends ClinicalScribeStartLookupInput {
  sessionId: string;
  patientId: string;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
  storageObjectRef: string;
  consent: RecordingConsentAttestation;
  startedAt: string;
  expiresAt: string;
}

export interface ReadClinicalScribeSessionInput {
  context: RequestContext;
  encounterId: string;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

export interface ReadNamedClinicalScribeSessionInput extends ReadClinicalScribeSessionInput {
  sessionId: string;
}

export interface TransitionClinicalScribeSessionInput extends ReadClinicalScribeSessionInput {
  sessionId: string;
  action: RecordingTransitionAction;
  expectedVersion: number;
  idempotencyKey: string;
  occurredAt: string;
}

export interface UpdateClinicalScribeStorageStateInput {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  actor: ClinicalScribeActor;
  correlationId: string;
  state: "DELETED" | "DELETION_PENDING";
  failureCode?: string;
  occurredAt: string;
}

export interface ClaimExpiredClinicalScribeSessionsInput {
  actor: ClinicalScribeActor & { role: "SYSTEM" };
  correlationId: string;
  occurredAt: string;
  limit: number;
}

export interface ClinicalScribeRepository {
  findStartReplay(
    input: ClinicalScribeStartLookupInput,
  ): Promise<ClinicalScribeSession | undefined>;
  createSession(
    input: CreateClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }>;
  readSessionHistory(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession[]>;
  readCurrentSession(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined>;
  findScopedSession(
    input: ReadNamedClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined>;
  transitionSession(
    input: TransitionClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }>;
  updateStorageState(
    input: UpdateClinicalScribeStorageStateInput,
  ): Promise<ClinicalScribeSession>;
  claimExpiredSessions(
    input: ClaimExpiredClinicalScribeSessionsInput,
  ): Promise<ClinicalScribeSession[]>;
}
