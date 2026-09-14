import type { RequestContext } from "../domain/patient.js";
import type { ClinicalScribeDoctorActor } from "./clinical-scribe-repository.js";

export interface CreateClinicalScribeStorageInput {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  expiresAt: string;
}

export interface DeleteClinicalScribeStorageInput {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  storageObjectRef: string;
}

export interface ClinicalScribeAudioObjectInput {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  storageObjectRef: string;
}

export interface WriteClinicalScribeAudioInput extends ClinicalScribeAudioObjectInput {
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
  idempotencyKey: string;
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
}

export interface ClinicalScribeAudioStorage {
  checkReady(): Promise<void>;
  createEncryptedSessionContainer(
    input: CreateClinicalScribeStorageInput,
  ): Promise<{ storageObjectRef: string }>;
  writeSessionAudio(
    input: WriteClinicalScribeAudioInput,
  ): Promise<{ replayed: boolean }>;
  readSessionAudio(
    input: ClinicalScribeAudioObjectInput,
  ): Promise<{ bytes: Uint8Array; contentType: string; fileName: string }>;
  deleteSessionContainer(
    input: DeleteClinicalScribeStorageInput,
  ): Promise<void>;
}
