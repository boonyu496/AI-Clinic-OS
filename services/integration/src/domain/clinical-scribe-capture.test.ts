import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  CAPTURE_MAX_ACTIVE_MS,
  captureDeviceState,
  captureStateForAcknowledgement,
  isValidCaptureAcknowledgement,
  presentCaptureDevice,
  validateCaptureChunk,
  validateCaptureProgress,
  validateCompleteCapture,
} from "./clinical-scribe-capture.js";

describe("clinical scribe capture domain", () => {
  it("marks a device offline after ten seconds", () => {
    expect(
      captureDeviceState(
        "READY",
        "2026-09-16T00:00:00.000Z",
        new Date("2026-09-16T00:00:10.000Z"),
      ),
    ).toBe("OFFLINE");
  });

  it("does not expose a patient dock on an offline device", () => {
    expect(
      presentCaptureDevice({
        id: "device-1",
        storedState: "READY",
        lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
        now: new Date("2026-09-16T00:00:10.000Z"),
        activeEncounterId: "encounter-a",
        activePatientLabel: "患者甲",
      }),
    ).toEqual({
      id: "device-1",
      state: "OFFLINE",
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      observedAt: "2026-09-16T00:00:10.000Z",
    });
  });

  it("accepts only command-compatible acknowledgements", () => {
    expect(captureStateForAcknowledgement("START", "RECORDING")).toBe(
      "RECORDING",
    );
    expect(() => captureStateForAcknowledgement("START", "PAUSED")).toThrow();
    expect(isValidCaptureAcknowledgement("STOP", "RECORDING")).toBe(false);
    expect(isValidCaptureAcknowledgement("STOP", "UPLOADING")).toBe(true);
  });

  it("rejects duration rollback and the thirty minute limit", () => {
    expect(() =>
      validateCaptureProgress({ previousActiveMs: 2_000, nextActiveMs: 1_999 }),
    ).toThrow();
    expect(() =>
      validateCaptureProgress({
        previousActiveMs: 0,
        nextActiveMs: CAPTURE_MAX_ACTIVE_MS + 1,
      }),
    ).toThrow("CAPTURE_LIMIT_REACHED");
  });

  it("validates chunk digest and complete sequence", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const contentSha256 = createHash("sha256").update(bytes).digest("hex");
    const manifest = {
      sequence: 0,
      durationMs: 100,
      byteLength: 3,
      contentSha256,
    };
    expect(() => validateCaptureChunk({ manifest, bytes })).not.toThrow();
    expect(validateCompleteCapture([manifest])).toEqual({
      durationMs: 100,
      byteLength: 3,
    });
    expect(() =>
      validateCompleteCapture([{ ...manifest, sequence: 1 }]),
    ).toThrow("CAPTURE_AUDIO_INCOMPLETE");
  });
});
