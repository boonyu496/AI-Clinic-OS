import type {
  CaptureAudioChunkManifest,
  CaptureCommandAction,
  CaptureDeviceView,
  CaptureFailureCode,
  CaptureRunState,
  CaptureRunView,
} from "../domain/clinical-scribe-capture.js";
import type { RequestContext } from "../domain/patient.js";
import type { ClinicalScribeDoctorActor } from "./clinical-scribe-repository.js";

interface CaptureIdentity {
  context: RequestContext;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

export interface ArmCaptureDeviceInput extends CaptureIdentity {
  deviceId: string;
  occurredAt: string;
}

export interface ReadCaptureDeviceInput extends CaptureIdentity {
  deviceId?: string;
  occurredAt: string;
}

export interface ReadActiveCaptureRunInput extends CaptureIdentity {
  occurredAt: string;
}

export interface ReleaseStaleEmptyCaptureRunInput extends ReadActiveCaptureRunInput {
  sessionId: string;
}

export interface SetActiveEncounterInput extends CaptureIdentity {
  deviceId: string;
  expectedBindingVersion: number;
  encounterId?: string | undefined;
  patientLabel?: string;
  occurredAt: string;
}

export interface BindCaptureRunInput extends CaptureIdentity {
  encounterId: string;
  sessionId: string;
  deviceId: string;
  occurredAt: string;
}

export interface ReadCaptureRunInput extends CaptureIdentity {
  encounterId: string;
  sessionId: string;
  occurredAt: string;
}

export interface QueueCaptureCommandInput extends ReadCaptureRunInput {
  action: CaptureCommandAction;
  idempotencyKey: string;
}

export interface CaptureHeartbeatInput extends CaptureIdentity {
  deviceId: string;
  occurredAt: string;
  microphoneReady?: boolean;
  acknowledgement?: {
    sessionId?: string | undefined;
    encounterId?: string | undefined;
    commandVersion: number;
    state: CaptureRunState;
    activeRecordingMs: number;
  };
}

export interface WriteCaptureChunkInput extends CaptureIdentity {
  encounterId: string;
  sessionId: string;
  deviceId: string;
  manifest: CaptureAudioChunkManifest;
  bytes: Uint8Array;
  occurredAt: string;
}

export interface ReadCaptureChunksInput extends ReadCaptureRunInput {
  deviceId: string;
}

export interface CaptureChunkRecord {
  manifest: CaptureAudioChunkManifest;
  bytes: Uint8Array;
}

export interface UpdateCaptureRunStateInput extends ReadCaptureRunInput {
  state: CaptureRunState;
  failureCode?: CaptureFailureCode;
  auditEvent:
    | "AUDIO_SEALED"
    | "TRANSCRIPTION_STARTED"
    | "DRAFTING_STARTED"
    | "DRAFT_READY"
    | "CAPTURE_INTERRUPTED"
    | "CAPTURE_FAILED";
}

export interface ExpireCaptureChunksInput {
  context: RequestContext;
  actor: { id: string; role: "SYSTEM" };
  doctorId: string;
  correlationId: string;
  encounterId: string;
  sessionId: string;
  occurredAt: string;
}

export interface ClinicalScribeCaptureRepository {
  readActiveRun(
    input: ReadActiveCaptureRunInput,
  ): Promise<CaptureRunView | undefined>;
  releaseStaleEmptyRun(
    input: ReleaseStaleEmptyCaptureRunInput,
  ): Promise<CaptureRunView>;
  armDevice(input: ArmCaptureDeviceInput): Promise<CaptureDeviceView>;
  readDevice(
    input: ReadCaptureDeviceInput,
  ): Promise<CaptureDeviceView | undefined>;
  setActiveEncounter(
    input: SetActiveEncounterInput,
  ): Promise<CaptureDeviceView | undefined>;
  bindRun(input: BindCaptureRunInput): Promise<CaptureRunView>;
  readRun(input: ReadCaptureRunInput): Promise<CaptureRunView | undefined>;
  queueCommand(
    input: QueueCaptureCommandInput,
  ): Promise<{ run: CaptureRunView; replayed: boolean }>;
  heartbeat(
    input: CaptureHeartbeatInput,
  ): Promise<{ device: CaptureDeviceView; run?: CaptureRunView }>;
  writeChunk(input: WriteCaptureChunkInput): Promise<{ replayed: boolean }>;
  readChunks(input: ReadCaptureChunksInput): Promise<CaptureChunkRecord[]>;
  deleteChunks(input: ReadCaptureChunksInput): Promise<void>;
  expireSessionChunks(input: ExpireCaptureChunksInput): Promise<number>;
  updateRunState(input: UpdateCaptureRunStateInput): Promise<CaptureRunView>;
}
