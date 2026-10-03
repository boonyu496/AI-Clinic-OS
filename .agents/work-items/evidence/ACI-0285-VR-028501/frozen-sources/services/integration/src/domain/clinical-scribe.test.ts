import { describe, expect, it } from "vitest";
import {
  calculateRecordingExpiry,
  canDeleteSessionAudio,
  ClinicalScribeDomainError,
  consentMaterialContentHash,
  isAudioRetentionExpired,
  isOpenRecordingSession,
  nextRecordingStatus,
  recordingExpiry,
  validateApprovedConsentMaterial,
  validateConsentAttestation,
} from "./clinical-scribe.js";

const now = new Date("2026-09-06T10:00:00.000Z");
const displayText =
  "SYNTHETIC_TEST_ONLY：同意本次问诊录音，并可随时暂停、停止或撤回。";
const material = {
  version: "synthetic-v1",
  displayText,
  contentSha256: consentMaterialContentHash(displayText),
  approvedAt: "2026-09-01T00:00:00.000Z",
  expiresAt: "2026-10-01T00:00:00.000Z",
  status: "APPROVED" as const,
  syntheticTestOnly: true,
};

describe("clinical scribe consent contract", () => {
  it("accepts an approved material only when its content hash matches", () => {
    expect(validateApprovedConsentMaterial(material, now)).toEqual(material);
    expect(() =>
      validateApprovedConsentMaterial(
        { ...material, contentSha256: "0".repeat(64) },
        now,
      ),
    ).toThrowError(
      expect.objectContaining({ code: "CONSENT_MATERIAL_INVALID" }),
    );
  });

  it("rejects expired material", () => {
    expect(() =>
      validateApprovedConsentMaterial(
        { ...material, expiresAt: "2026-09-06T09:59:59.000Z" },
        now,
      ),
    ).toThrowError(
      expect.objectContaining({ code: "CONSENT_MATERIAL_EXPIRED" }),
    );
  });

  it("binds an explicit attestation to the exact material version and hash", () => {
    const attestation = {
      materialVersion: material.version,
      materialContentSha256: material.contentSha256,
      subject: "PATIENT" as const,
      method: "VERBAL" as const,
      confirmedAt: "2026-09-06T09:55:00.000Z",
      explicitlyConfirmed: true as const,
    };
    expect(validateConsentAttestation(attestation, material, now)).toEqual(
      attestation,
    );
    expect(() =>
      validateConsentAttestation(
        { ...attestation, materialVersion: "other" },
        material,
        now,
      ),
    ).toThrowError(
      expect.objectContaining({ code: "CONSENT_ATTESTATION_MISMATCH" }),
    );
  });

  it("rejects stale and future consent attestations", () => {
    const base = {
      materialVersion: material.version,
      materialContentSha256: material.contentSha256,
      subject: "PATIENT" as const,
      method: "VERBAL" as const,
      explicitlyConfirmed: true as const,
    };
    for (const confirmedAt of [
      "2026-09-06T08:59:59.000Z",
      "2026-09-06T10:05:01.000Z",
    ]) {
      expect(() =>
        validateConsentAttestation({ ...base, confirmedAt }, material, now),
      ).toThrowError(
        expect.objectContaining({ code: "CONSENT_ATTESTATION_TIME_INVALID" }),
      );
    }
  });
});

describe("clinical scribe recording state", () => {
  it("treats only recording and paused sessions as open", () => {
    expect(isOpenRecordingSession("RECORDING")).toBe(true);
    expect(isOpenRecordingSession("PAUSED")).toBe(true);
    expect(isOpenRecordingSession("STOPPED")).toBe(false);
    expect(isOpenRecordingSession("CONSENT_WITHDRAWN")).toBe(false);
  });

  it("allows only the explicit safe transition graph", () => {
    expect(nextRecordingStatus("RECORDING", "PAUSE")).toBe("PAUSED");
    expect(nextRecordingStatus("PAUSED", "RESUME")).toBe("RECORDING");
    expect(nextRecordingStatus("RECORDING", "STOP")).toBe("STOPPED");
    expect(nextRecordingStatus("STOPPED", "WITHDRAW_CONSENT")).toBe(
      "CONSENT_WITHDRAWN",
    );
  });

  it("rejects terminal or invalid transitions", () => {
    expect(() => nextRecordingStatus("RECORDING", "RESUME")).toThrowError(
      ClinicalScribeDomainError,
    );
    expect(() =>
      nextRecordingStatus("CONSENT_WITHDRAWN", "RESUME"),
    ).toThrowError(
      expect.objectContaining({ code: "RECORDING_TRANSITION_NOT_ALLOWED" }),
    );
  });

  it("sets the default encrypted-container expiry to 24 hours", () => {
    expect(recordingExpiry(now)).toBe("2026-09-07T10:00:00.000Z");
  });

  it("calculates retention expiry bounded between 1 hour and 7 days", () => {
    // Underflow clamped to 1 hour
    expect(calculateRecordingExpiry(now, 10 * 60 * 1_000)).toBe(
      "2026-09-06T11:00:00.000Z",
    );
    // Overflow clamped to 7 days
    expect(calculateRecordingExpiry(now, 30 * 24 * 60 * 60 * 1_000)).toBe(
      "2026-09-13T10:00:00.000Z",
    );
    // Custom valid duration (48 hours)
    expect(calculateRecordingExpiry(now, 48 * 60 * 60 * 1_000)).toBe(
      "2026-09-08T10:00:00.000Z",
    );
  });

  it("evaluates audio retention expiry accurately", () => {
    const session = { expiresAt: "2026-09-07T10:00:00.000Z" };
    expect(
      isAudioRetentionExpired(session, new Date("2026-09-07T09:59:59.000Z")),
    ).toBe(false);
    expect(
      isAudioRetentionExpired(session, new Date("2026-09-07T10:00:00.000Z")),
    ).toBe(true);
    expect(
      isAudioRetentionExpired(session, new Date("2026-09-07T10:00:01.000Z")),
    ).toBe(true);
  });

  it("permits audio deletion only when recording is stopped or consent withdrawn", () => {
    expect(
      canDeleteSessionAudio({ status: "RECORDING", storageState: "READY" }),
    ).toEqual({
      allowed: false,
      reason:
        "正在录音或暂停的会话不允许直接删除音频，必须先停止录音或撤回同意。",
    });
    expect(
      canDeleteSessionAudio({ status: "PAUSED", storageState: "READY" }),
    ).toEqual({
      allowed: false,
      reason:
        "正在录音或暂停的会话不允许直接删除音频，必须先停止录音或撤回同意。",
    });
    expect(
      canDeleteSessionAudio({ status: "STOPPED", storageState: "READY" }),
    ).toEqual({ allowed: true });
    expect(
      canDeleteSessionAudio({
        status: "CONSENT_WITHDRAWN",
        storageState: "READY",
      }),
    ).toEqual({ allowed: true });
    expect(
      canDeleteSessionAudio({ status: "STOPPED", storageState: "DELETED" }),
    ).toEqual({ allowed: false, reason: "音频已处于已删除状态。" });
  });
});
