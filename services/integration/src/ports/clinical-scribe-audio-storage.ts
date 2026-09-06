import type { RequestContext } from "../domain/patient.js";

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

export interface ClinicalScribeAudioStorage {
  checkReady(): Promise<void>;
  createEncryptedSessionContainer(
    input: CreateClinicalScribeStorageInput,
  ): Promise<{ storageObjectRef: string }>;
  deleteSessionContainer(
    input: DeleteClinicalScribeStorageInput,
  ): Promise<void>;
}
