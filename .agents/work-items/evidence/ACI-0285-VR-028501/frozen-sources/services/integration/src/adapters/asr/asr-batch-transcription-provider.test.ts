import { describe, expect, it } from "vitest";

import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionInput,
  type AsrBatchTranscriptionResult,
} from "../../ports/asr-batch-transcription-provider.js";
import { RuntimeLockedAsrBatchTranscriptionProvider } from "./runtime-locked-asr-batch-transcription-provider.js";
import { SyntheticFakeAsrBatchTranscriptionProvider } from "./synthetic-fake-asr-batch-transcription-provider.js";
import { ValidatedAsrBatchTranscriptionProvider } from "./validated-asr-batch-transcription-provider.js";

const input: AsrBatchTranscriptionInput = {
  tenantId: "ten_synthetic",
  clinicId: "cli_synthetic",
  encounterId: "enc_synthetic",
  storageObjectRef: "scribe/ten_synthetic/cli_synthetic/enc_synthetic/audio-1",
  durationMs: 4_000,
  contentType: "audio/wav",
  languageHint: "zh-CN",
  correlationId: "11111111-1111-4111-8111-111111111111",
};

const validResult: AsrBatchTranscriptionResult = {
  provider: "SYNTHETIC_TEST_ONLY",
  model: "synthetic-contract-fixture",
  modelVersion: "1",
  language: "zh-CN",
  segments: [
    {
      startMs: 0,
      endMs: 1_500,
      text: "患者陈述合成测试内容。",
      confidence: 0.96,
      uncertainty: "NONE",
    },
    {
      startMs: 1_500,
      endMs: 4_000,
      text: "药名听辨不确定，需人工核对。",
      confidence: 0.42,
      uncertainty: "LOW_CONFIDENCE",
    },
  ],
};

describe("ACI-0118 batch transcription seam", () => {
  it("fails closed without a selected runtime provider", async () => {
    const provider = new RuntimeLockedAsrBatchTranscriptionProvider();

    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      name: "AsrBatchTranscriptionError",
      code: "ASR_UNAVAILABLE",
      retryable: false,
      manualWorkflowRequired: true,
    });
  });

  it("returns a defensive copy from the explicitly synthetic fake", async () => {
    const fake = new SyntheticFakeAsrBatchTranscriptionProvider(validResult);
    const first = await fake.transcribeBatch(input);
    first.segments[0]!.text = "mutated";

    const second = await fake.transcribeBatch(input);

    expect(second).toEqual(validResult);
    expect(fake.classification).toBe("SYNTHETIC_TEST_ONLY");
  });

  it("preserves timestamps, confidence, and uncertainty through validation", async () => {
    const provider = new ValidatedAsrBatchTranscriptionProvider(
      new SyntheticFakeAsrBatchTranscriptionProvider(validResult),
    );

    await expect(provider.transcribeBatch(input)).resolves.toEqual(validResult);
  });

  it.each([
    ["blank text", { ...validResult.segments[0], text: "   " }],
    ["negative start", { ...validResult.segments[0], startMs: -1 }],
    ["reverse timestamps", { ...validResult.segments[0], endMs: -1 }],
    ["duration overflow", { ...validResult.segments[0], endMs: 4_001 }],
    ["confidence overflow", { ...validResult.segments[0], confidence: 1.01 }],
    ["non-finite confidence", { ...validResult.segments[0], confidence: NaN }],
    [
      "missing uncertainty",
      { ...validResult.segments[0], uncertainty: undefined },
    ],
  ])("rejects invalid provider output: %s", async (_label, invalidSegment) => {
    const fake = new SyntheticFakeAsrBatchTranscriptionProvider({
      ...validResult,
      segments: [
        invalidSegment as AsrBatchTranscriptionResult["segments"][number],
      ],
    });
    const provider = new ValidatedAsrBatchTranscriptionProvider(fake);

    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_INVALID_RESPONSE",
      retryable: false,
      manualWorkflowRequired: true,
    });
  });

  it("rejects overlapping or out-of-order segments", async () => {
    const fake = new SyntheticFakeAsrBatchTranscriptionProvider({
      ...validResult,
      segments: [
        validResult.segments[0]!,
        { ...validResult.segments[1]!, startMs: 1_000 },
      ],
    });

    await expect(
      new ValidatedAsrBatchTranscriptionProvider(fake).transcribeBatch(input),
    ).rejects.toMatchObject({ code: "ASR_INVALID_RESPONSE" });
  });

  it("rejects an empty provider result", async () => {
    const fake = new SyntheticFakeAsrBatchTranscriptionProvider({
      ...validResult,
      segments: [],
    });

    await expect(
      new ValidatedAsrBatchTranscriptionProvider(fake).transcribeBatch(input),
    ).rejects.toMatchObject({ code: "ASR_INVALID_RESPONSE" });
  });

  it.each([
    ["ASR_UNAVAILABLE", false],
    ["ASR_TIMEOUT", true],
    ["ASR_REJECTED", false],
  ] as const)(
    "preserves stable provider failure %s without sensitive detail",
    async (code, retryable) => {
      const provider = new ValidatedAsrBatchTranscriptionProvider(
        new SyntheticFakeAsrBatchTranscriptionProvider(
          new AsrBatchTranscriptionError(code, retryable),
        ),
      );

      await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
        code,
        retryable,
        message: "语音转写不可用，请继续手工记录。",
        manualWorkflowRequired: true,
      });
    },
  );

  it("maps unknown adapter failures to a retryable unavailable error", async () => {
    const provider = new ValidatedAsrBatchTranscriptionProvider({
      async transcribeBatch() {
        throw new Error("provider internal detail");
      },
    });

    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_UNAVAILABLE",
      retryable: true,
      message: "语音转写不可用，请继续手工记录。",
    });
  });

  it("rejects invalid scoped input before invoking the delegate", async () => {
    let called = false;
    const provider = new ValidatedAsrBatchTranscriptionProvider({
      async transcribeBatch() {
        called = true;
        return validResult;
      },
    });

    await expect(
      provider.transcribeBatch({ ...input, tenantId: "../outside" }),
    ).rejects.toMatchObject({ code: "ASR_REJECTED" });
    expect(called).toBe(false);
  });

  it("rejects a traversal-like storage reference before invoking the delegate", async () => {
    let called = false;
    const provider = new ValidatedAsrBatchTranscriptionProvider({
      async transcribeBatch() {
        called = true;
        return validResult;
      },
    });

    await expect(
      provider.transcribeBatch({
        ...input,
        storageObjectRef: "scribe/../outside",
      }),
    ).rejects.toMatchObject({ code: "ASR_REJECTED" });
    expect(called).toBe(false);
  });
});
