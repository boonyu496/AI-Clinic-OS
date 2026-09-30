import { describe, expect, it, vi } from "vitest";
import { AsrBatchTranscriptionError } from "../../ports/asr-batch-transcription-provider.js";
import {
  IflytekLfasrBatchTranscriptionProvider,
  createIflytekLfasrSigna,
  iflytekUncertainty,
  parseIflytekLfasrOrderResult,
} from "./iflytek-lfasr-batch-transcription-provider.js";

const input = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  storageObjectRef: "scribe/tenant-a/clinic-a/enc-1/audio-1",
  durationMs: 4_000,
  contentType: "audio/wav",
  languageHint: "zh-CN",
  correlationId: "11111111-1111-4111-8111-111111111111",
};

const orderResult = JSON.stringify({
  lattice: [
    {
      json_1best: JSON.stringify({
        st: {
          bg: "0",
          ed: "1500",
          rt: [{ ws: [{ cw: [{ w: "患者陈述合成测试内容。", wc: "0.96" }] }] }],
        },
      }),
    },
  ],
});

describe("Iflytek LFASR batch transcription", () => {
  it("signs with HMAC-SHA1 and parses medical lattice segments", () => {
    const signa = createIflytekLfasrSigna(
      "appid1234",
      "secret1234",
      "1700000000",
    );
    expect(signa).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(parseIflytekLfasrOrderResult(orderResult, 4_000)).toEqual([
      {
        startMs: 0,
        endMs: 1_500,
        text: "患者陈述合成测试内容。",
        confidence: 0.96,
        uncertainty: "NONE",
      },
    ]);
  });

  it("keeps official millisecond sentence timestamps instead of treating them as 10ms frames", () => {
    const official = JSON.stringify({
      lattice: [
        {
          json_1best: JSON.stringify({
            st: {
              bg: "50",
              ed: "1840",
              rt: [{ ws: [{ cw: [{ w: "这是一条测试音频。", wc: "1.0" }] }] }],
            },
          }),
        },
      ],
    });
    expect(parseIflytekLfasrOrderResult(official, 2_000)).toEqual([
      {
        startMs: 50,
        endMs: 1_840,
        text: "这是一条测试音频。",
        confidence: 1,
        uncertainty: "NONE",
      },
    ]);
  });

  it("uploads then polls with mocked HTTP and never logs credentials", async () => {
    const fetchImplementation = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: "000000",
          content: { orderId: "order-synthetic-1" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: "000000",
          content: {
            orderId: "order-synthetic-1",
            orderInfo: { status: 4 },
            orderResult,
          },
        }),
      });
    const expectedSigna = createIflytekLfasrSigna(
      "synthetic1",
      "synthetic-api-key",
      "1700000000",
    );
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-api-key",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "synthetic.wav",
      }),
      sleep: async () => undefined,
      nowSeconds: () => 1_700_000_000,
    });
    const result = await provider.transcribeBatch(input);
    expect(result.provider).toBe("IFLYTEK");
    expect(result.model).toBe("lfasr-medical");
    expect(result.segments[0]?.text).toBe("患者陈述合成测试内容。");
    const urls = fetchImplementation.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("raasr.xfyun.cn");
    expect(urls[0]).toContain("/v2/api/upload");
    expect(urls[0]).toContain("appId=");
    expect(new URL(urls[0]!).searchParams.has("appid")).toBe(false);
    expect(new URL(urls[1]!).searchParams.has("appid")).toBe(false);
    expect(urls[0]).toContain("standardWav=1");
    expect(urls[0]).toContain("duration=4000");
    expect(urls[0]).toContain(`signa=${encodeURIComponent(expectedSigna)}`);
    expect(urls[1]).toContain("/v2/api/getResult");
    expect(fetchImplementation.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
    });
    expect(fetchImplementation.mock.calls[1]?.[1]).toMatchObject({
      method: "GET",
    });
    expect(urls.join("\n")).not.toContain("synthetic-api-secret");
  });

  it("classifies ambiguous and low-confidence segments instead of treating them as NONE", () => {
    expect(iflytekUncertainty(0.96)).toBe("NONE");
    expect(iflytekUncertainty(0.4)).toBe("LOW_CONFIDENCE");
    expect(iflytekUncertainty(0.1)).toBe("AMBIGUOUS");
    const lattice = JSON.stringify({
      lattice: [
        {
          json_1best: JSON.stringify({
            st: {
              bg: "0",
              ed: "800",
              rt: [{ ws: [{ cw: [{ w: "含糊", wc: "0.12" }] }] }],
            },
          }),
        },
      ],
    });
    expect(parseIflytekLfasrOrderResult(lattice, 1_000)[0]?.uncertainty).toBe(
      "AMBIGUOUS",
    );
  });

  it("keeps a nested empty-segments code when the lattice has no usable text", async () => {
    await expect(async () =>
      parseIflytekLfasrOrderResult(JSON.stringify({ lattice: [] }), 1_000),
    ).rejects.toMatchObject({
      code: "ASR_INVALID_RESPONSE",
      cause: { code: "empty-segments" },
    });
  });

  it("fails closed without an audio loader", async () => {
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-api-secret",
      },
    });
    await expect(provider.transcribeBatch(input)).rejects.toBeInstanceOf(
      AsrBatchTranscriptionError,
    );
  });

  it("intercepts empty or missing credentials before outbound request and tags 26601", async () => {
    const fetchImplementation = vi.fn();
    const providerMissingAppId = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "   ",
        apiKey: "valid-key-1234",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    await expect(
      providerMissingAppId.transcribeBatch(input),
    ).rejects.toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "26601", descInfo: "no appId info" },
    });
    expect(fetchImplementation).not.toHaveBeenCalled();

    const providerMissingSecret = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "valid-app-1234",
        apiKey: "   ",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    await expect(
      providerMissingSecret.transcribeBatch(input),
    ).rejects.toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "26601", descInfo: "no secret info" },
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it("captures cloud iFlytek 26601 error and preserves cause code without leaking credentials", async () => {
    const fetchImplementation = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: "26601",
        descInfo: "no appId info; key-26601-secret",
      }),
    });
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "app-26601-test",
        apiKey: "key-26601-secret",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    let failure: unknown;
    try {
      await provider.transcribeBatch(input);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "26601" },
    });
    expect((failure as AsrBatchTranscriptionError).cause).not.toHaveProperty(
      "descInfo",
    );
    expect(String((failure as AsrBatchTranscriptionError).cause)).not.toContain(
      "key-26601-secret",
    );
  });

  it("captures cloud iFlytek 26610 appId illegal and preserves structured cause", async () => {
    const fetchImplementation = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: "26610",
        descInfo: "appId illegal",
      }),
    });
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "illegal-app-id",
        apiKey: "mismatched-key",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "26610" },
    });
  });

  it("retains a numeric provider code on an HTTP 400 response without exposing its description", async () => {
    const fetchImplementation = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        code: "26601",
        descInfo: "secret-in-upstream-body",
      }),
    });
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "valid-app-1",
        apiKey: "valid-key-1",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    let failure: unknown;
    try {
      await provider.transcribeBatch(input);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "26601" },
    });
    expect((failure as AsrBatchTranscriptionError).cause).not.toHaveProperty(
      "descInfo",
    );
  });

  it("rejects a malformed upstream code instead of including it in an error", async () => {
    const fetchImplementation = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ code: "secret-in-code" }),
    });
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "valid-app-1",
        apiKey: "valid-key-1",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
    });
    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_INVALID_RESPONSE",
    });
  });

  it("rejects empty audio bytes before upload", async () => {
    const fetchImplementation = vi.fn();
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "valid-app-1",
        apiKey: "valid-key-1",
        apiSecret: "",
      },
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([]),
        fileName: "empty.wav",
      }),
    });
    await expect(provider.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_UNAVAILABLE",
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it("handles status -1 and failType in pollResult cleanly", async () => {
    const fetchWithStatusNegative1 = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: "000000",
          content: { orderId: "order-aborted-1" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: "000000",
          content: {
            orderId: "order-aborted-1",
            orderInfo: { status: -1 },
          },
        }),
      });

    const providerAborted = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "valid-app-1",
        apiKey: "valid-key-1",
        apiSecret: "",
      },
      fetchImplementation: fetchWithStatusNegative1 as unknown as typeof fetch,
      loadAudio: async () => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        fileName: "test.wav",
      }),
      sleep: async () => undefined,
    });
    await expect(providerAborted.transcribeBatch(input)).rejects.toMatchObject({
      code: "ASR_REJECTED",
      cause: { code: "status:-1" },
    });
  });
});
