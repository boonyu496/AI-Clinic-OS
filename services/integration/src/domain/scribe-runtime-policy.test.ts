import { describe, expect, it } from "vitest";
import {
  aiRunProviderId,
  evaluatePlatformProviderSecret,
  evaluateProviderSecretSubmission,
  iflytekSignaSecret,
  isDomesticOrTestEndpoint,
  openProviderSecret,
  sealProviderSecret,
} from "./scribe-runtime-policy.js";

describe("aiRunProviderId", () => {
  it("stores the assigned vendor instead of assuming DeepSeek", () => {
    expect(aiRunProviderId("DEEPSEEK")).toBe("deepseek");
    expect(aiRunProviderId("OPENAI_COMPATIBLE")).toBe("openai_compatible");
    expect(aiRunProviderId(undefined)).toBe("deepseek");
  });
});

describe("evaluatePlatformProviderSecret", () => {
  it("accepts iFlytek ASR credentials and keeps DeepSeek LLM on a domestic endpoint", () => {
    const asr = evaluatePlatformProviderSecret({
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      appId: "synthetic-app",
      apiKey: "synthetic-api-key",
      apiSecret: "synthetic-api-secret",
      processingRegion: "CN",
    });
    expect(asr).toMatchObject({
      outcome: "ACCEPTABLE",
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      displayName: "科大讯飞 录音文件转写",
      endpoint: "https://raasr.xfyun.cn",
    });
    if (asr.outcome === "ACCEPTABLE" && asr.payload.vendor === "IFLYTEK") {
      expect(asr.payload.apiKey).toBe("synthetic-api-key");
      expect(asr.payload.apiSecret).toBe("synthetic-api-key");
    }
    expect(
      iflytekSignaSecret({
        apiKey: "synthetic-api-key",
        apiSecret: "",
      }),
    ).toBe("synthetic-api-key");
    expect(
      iflytekSignaSecret({
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-webapi-secret",
      }),
    ).toBe("synthetic-api-key");

    expect(
      evaluatePlatformProviderSecret({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic-app",
        apiKey: "synthetic-api-key",
        processingRegion: "CN",
      }),
    ).toMatchObject({
      outcome: "ACCEPTABLE",
      payload: {
        vendor: "IFLYTEK",
        appId: "synthetic-app",
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-api-key",
      },
    });

    const llm = evaluatePlatformProviderSecret(
      {
        kind: "LLM_NOTE_DRAFT",
        vendor: "OPENAI_COMPATIBLE",
        apiKey: "synthetic-llm-key",
        processingRegion: "CN",
        endpoint: "https://llm.example.cn/v1",
        model: "domestic-chat",
      },
      { allowedCustomHosts: ["llm.example.cn"] },
    );
    expect(llm).toMatchObject({
      outcome: "ACCEPTABLE",
      kind: "LLM_NOTE_DRAFT",
      vendor: "OPENAI_COMPATIBLE",
      displayName: "境内 OpenAI 兼容大模型",
    });
  });

  it("does not treat iFlytek as the LLM vendor and accepts official DeepSeek", () => {
    expect(
      evaluatePlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: "IFLYTEK",
        appId: "synthetic-app",
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-api-secret",
        processingRegion: "CN",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "KIND_VENDOR_MISMATCH" });
    expect(
      evaluatePlatformProviderSecret({
        kind: "ASR_TRANSCRIPTION",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-llm-key",
        processingRegion: "CN",
        endpoint: "https://llm.example.cn/v1",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "KIND_VENDOR_MISMATCH" });
    expect(
      evaluatePlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-llm-key",
        processingRegion: "CN",
        endpoint: "https://api.deepseek.com/v1",
      }),
    ).toMatchObject({
      outcome: "ACCEPTABLE",
      vendor: "DEEPSEEK",
      endpoint: "https://api.deepseek.com/v1",
    });
    expect(
      evaluatePlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-llm-key",
        processingRegion: "CN",
      }),
    ).toMatchObject({
      outcome: "ACCEPTABLE",
      vendor: "DEEPSEEK",
      endpoint: "https://api.deepseek.com/v1",
    });
    expect(
      evaluatePlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: "OPENAI_COMPATIBLE",
        apiKey: "synthetic-llm-key",
        processingRegion: "CN",
        endpoint: "https://api.openai.com/v1",
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "OVERSEAS_PROCESSING_FORBIDDEN",
    });
  });

  it("rejects retired clinic-admin secret strings and overseas ASR hosts", () => {
    expect(
      evaluateProviderSecretSubmission({
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-1",
        processingRegion: "CN",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "SECRET_MISSING" });
    expect(
      evaluatePlatformProviderSecret({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic-app",
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-api-secret",
        processingRegion: "CN",
        endpoint: "https://api.openai.com/v1/audio",
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "OVERSEAS_PROCESSING_FORBIDDEN",
    });
    expect(
      isDomesticOrTestEndpoint("https://raasr.xfyun.cn/v2/api/upload"),
    ).toBe(true);
    expect(isDomesticOrTestEndpoint("https://llm.example.cn/v1")).toBe(false);
    expect(isDomesticOrTestEndpoint("https://api.deepseek.com/v1")).toBe(true);
    expect(isDomesticOrTestEndpoint("https://api.openai.com/v1")).toBe(false);
  });
});

describe("sealProviderSecret", () => {
  it("round-trips without storing plaintext beside ciphertext", () => {
    const keyHex = "a".repeat(64);
    const context = {
      tenantId: "tenant-a",
      kind: "ASR_TRANSCRIPTION" as const,
      vendor: "IFLYTEK" as const,
      version: 1,
      encryptionContextVersion: 1 as const,
    };
    const sealed = sealProviderSecret("synthetic-asr-key-1", keyHex, context);
    expect(sealed.ciphertext.includes(Buffer.from("synthetic-asr-key-1"))).toBe(
      false,
    );
    expect(openProviderSecret(sealed, keyHex, context)).toBe(
      "synthetic-asr-key-1",
    );
    expect(() =>
      openProviderSecret(sealed, keyHex, {
        ...context,
        tenantId: "tenant-b",
      }),
    ).toThrow();
  });
});
