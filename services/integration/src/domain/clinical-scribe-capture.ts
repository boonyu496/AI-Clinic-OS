import { createHash } from "node:crypto";

export const CAPTURE_HEARTBEAT_INTERVAL_MS = 1_000;
export const CAPTURE_UNSTABLE_AFTER_MS = 5_000;
export const CAPTURE_OFFLINE_AFTER_MS = 10_000;
export const CAPTURE_COMMAND_TIMEOUT_MS = 10_000;
export const CAPTURE_CHUNK_MAX_BYTES = 1_048_576;
export const CAPTURE_TOTAL_MAX_BYTES = 67_108_864;
export const CAPTURE_MAX_ACTIVE_MS = 30 * 60 * 1_000;
export const CAPTURE_LIMIT_WARNING_MS = 29 * 60 * 1_000;

export type CaptureDeviceState = "READY" | "BUSY" | "OFFLINE" | "REVOKED";

export type CaptureRunState =
  | "STARTING"
  | "RECORDING"
  | "PAUSED"
  | "UPLOADING"
  | "TRANSCRIBING"
  | "DRAFTING"
  | "DRAFT_READY"
  | "INTERRUPTED"
  | "FAILED"
  | "CONSENT_WITHDRAWN";

export type CaptureCommandAction =
  "START" | "PAUSE" | "RESUME" | "STOP" | "WITHDRAW_CONSENT";

export type CaptureFailureCode =
  | "CAPTURE_DEVICE_OFFLINE"
  | "CAPTURE_COMMAND_TIMEOUT"
  | "CAPTURE_AUDIO_INCOMPLETE"
  | "CAPTURE_LIMIT_REACHED"
  | "CAPTURE_AUDIO_DELETED"
  | "CAPTURE_DRAFT_EMPTY"
  | "CAPTURE_DRAFT_INVALID"
  | "CAPTURE_DRAFT_UNAVAILABLE"
  | "CAPTURE_ENCOUNTER_CHANGED";

export interface CaptureDeviceView {
  id: string;
  state: CaptureDeviceState;
  lastHeartbeatAt: string;
  microphoneReady?: boolean;
  observedAt?: string;
  activeEncounterId?: string;
  activePatientLabel?: string;
  bindingVersion?: number;
}

export interface CaptureCommandView {
  version: number;
  action: CaptureCommandAction;
  encounterId: string;
  sessionId: string;
}

export interface CaptureRunView {
  sessionId: string;
  encounterId: string;
  deviceId: string;
  state: CaptureRunState;
  activeRecordingMs: number;
  lastHeartbeatAt: string;
  commandVersion: number;
  acknowledgedCommandVersion: number;
  commandIssuedAt: string;
  command?: CaptureCommandView;
  failureCode?: CaptureFailureCode;
}

export interface CaptureAudioChunkManifest {
  sequence: number;
  durationMs: number;
  byteLength: number;
  contentSha256: string;
}

// Recovery is limited to the first START which the phone never confirmed.
// A paused/recorded/processing run remains occupied, even after its lease expires.
export function canRetireUnconfirmedCaptureStart(
  run: CaptureRunView,
  now: Date,
): boolean {
  return (
    ["STARTING", "INTERRUPTED"].includes(run.state) &&
    run.commandVersion === 1 &&
    run.acknowledgedCommandVersion === 0 &&
    run.activeRecordingMs === 0 &&
    run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
    now.getTime() - Date.parse(run.commandIssuedAt) >=
      CAPTURE_COMMAND_TIMEOUT_MS
  );
}

export function captureDeviceState(
  stored: Exclude<CaptureDeviceState, "OFFLINE">,
  lastHeartbeatAt: string,
  now: Date,
): CaptureDeviceState {
  if (stored === "REVOKED") return "REVOKED";
  return now.getTime() - Date.parse(lastHeartbeatAt) >= CAPTURE_OFFLINE_AFTER_MS
    ? "OFFLINE"
    : stored;
}

export function presentCaptureDevice(input: {
  id: string;
  microphoneReady?: boolean;
  storedState: Exclude<CaptureDeviceState, "OFFLINE">;
  lastHeartbeatAt: string;
  now: Date;
  activeEncounterId?: string;
  activePatientLabel?: string;
  bindingVersion?: number;
}): CaptureDeviceView {
  const state = captureDeviceState(
    input.storedState,
    input.lastHeartbeatAt,
    input.now,
  );
  const dockingLive = state === "READY" || state === "BUSY";
  return {
    id: input.id,
    state,
    lastHeartbeatAt: input.lastHeartbeatAt,
    microphoneReady:
      state !== "OFFLINE" &&
      state !== "REVOKED" &&
      input.microphoneReady === true,
    observedAt: input.now.toISOString(),
    bindingVersion: input.bindingVersion ?? 0,
    ...(dockingLive && input.activeEncounterId
      ? { activeEncounterId: input.activeEncounterId }
      : {}),
    ...(dockingLive && input.activePatientLabel
      ? { activePatientLabel: input.activePatientLabel }
      : {}),
  };
}

export function captureConnectionIsUnstable(
  lastHeartbeatAt: string,
  now: Date,
): boolean {
  return (
    now.getTime() - Date.parse(lastHeartbeatAt) >= CAPTURE_UNSTABLE_AFTER_MS
  );
}

export function captureStateForAcknowledgement(
  action: CaptureCommandAction,
  actualState: CaptureRunState,
): CaptureRunState {
  const allowed: Record<CaptureCommandAction, readonly CaptureRunState[]> = {
    START: ["RECORDING", "INTERRUPTED", "FAILED"],
    PAUSE: ["PAUSED", "INTERRUPTED", "FAILED"],
    RESUME: ["RECORDING", "INTERRUPTED", "FAILED"],
    STOP: ["UPLOADING", "FAILED"],
    WITHDRAW_CONSENT: ["CONSENT_WITHDRAWN"],
  };
  if (!allowed[action].includes(actualState)) {
    throw new Error(`Invalid ${action} acknowledgement: ${actualState}`);
  }
  return actualState;
}

export function validateCaptureProgress(input: {
  previousActiveMs: number;
  nextActiveMs: number;
}): void {
  if (
    !Number.isInteger(input.nextActiveMs) ||
    input.nextActiveMs < input.previousActiveMs
  ) {
    throw new Error("Capture active duration must be a monotonic integer");
  }
  if (input.nextActiveMs > CAPTURE_MAX_ACTIVE_MS) {
    throw new Error("CAPTURE_LIMIT_REACHED");
  }
}

export function validateCaptureChunk(input: {
  manifest: CaptureAudioChunkManifest;
  bytes: Uint8Array;
}): void {
  const { manifest, bytes } = input;
  if (!Number.isInteger(manifest.sequence) || manifest.sequence < 0) {
    throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  }
  if (!Number.isInteger(manifest.durationMs) || manifest.durationMs <= 0) {
    throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  }
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > CAPTURE_CHUNK_MAX_BYTES ||
    manifest.byteLength !== bytes.byteLength
  ) {
    throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== manifest.contentSha256.toLowerCase()) {
    throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  }
}

export function validateCompleteCapture(
  manifests: readonly CaptureAudioChunkManifest[],
): { durationMs: number; byteLength: number } {
  if (manifests.length === 0) throw new Error("CAPTURE_AUDIO_INCOMPLETE");
  let durationMs = 0;
  let byteLength = 0;
  manifests.forEach((manifest, index) => {
    if (manifest.sequence !== index)
      throw new Error("CAPTURE_AUDIO_INCOMPLETE");
    durationMs += manifest.durationMs;
    byteLength += manifest.byteLength;
  });
  if (
    durationMs <= 0 ||
    durationMs > CAPTURE_MAX_ACTIVE_MS ||
    byteLength > CAPTURE_TOTAL_MAX_BYTES
  ) {
    throw new Error("CAPTURE_LIMIT_REACHED");
  }
  return { durationMs, byteLength };
}

// Device labels are deliberately a small whitelist, never arbitrary narrative.
export function isSafeCapturePatientLabel(label: string): boolean {
  return /^[\p{L}\p{N}]\*{1,64}[\p{L}\p{N}]?(?: · (?:男|女|未知)(?: \d{1,3}岁)?| · 门诊)?$/u.test(
    label,
  );
}
