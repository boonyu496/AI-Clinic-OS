import { describe, expect, it } from "vitest";
import {
  evaluateProviderSecretSubmission,
  isDomesticOrTestEndpoint,
  openProviderSecret,
  sealProviderSecret,
} from "./scribe-runtime-policy.js";

describe("evaluateProviderSecretSubmission", () => {
  it("accepts a domestic ASR key without echoing the secret", () => {
    const result = evaluateProviderSecretSubmission({
      kind: "ASR_TRANSCRIPTION",
      secret: "synthetic-asr-key-1",
      processingRegion: "CN",
    });
    expect(result).toEqual({
      outcome: "ACCEPTABLE",
      kind: "ASR_TRANSCRIPTION",
      processingRegion: "CN",
    });
  });

  it("rejects overseas endpoints and non-CN regions", () => {
    expect(
      evaluateProviderSecretSubmission({
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-1",
        processingRegion: "US",
        endpoint: "https://api.openai.com/v1/audio",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "PROCESSING_REGION_REQUIRED" });
    expect(
      evaluateProviderSecretSubmission({
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-1",
        processingRegion: "CN",
        endpoint: "https://api.openai.com/v1/audio",
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "OVERSEAS_PROCESSING_FORBIDDEN",
    });
    expect(isDomesticOrTestEndpoint("https://asr.example.test/v1")).toBe(true);
    expect(isDomesticOrTestEndpoint("https://asr.aliyuncs.com")).toBe(false);
    expect(isDomesticOrTestEndpoint("https://asr.tencentcloudapi.com.cn")).toBe(
      true,
    );
  });
});

describe("sealProviderSecret", () => {
  it("round-trips without storing plaintext beside ciphertext", () => {
    const keyHex = "a".repeat(64);
    const sealed = sealProviderSecret("synthetic-asr-key-1", keyHex);
    expect(sealed.ciphertext.includes(Buffer.from("synthetic-asr-key-1"))).toBe(
      false,
    );
    expect(openProviderSecret(sealed, keyHex)).toBe("synthetic-asr-key-1");
  });
});
