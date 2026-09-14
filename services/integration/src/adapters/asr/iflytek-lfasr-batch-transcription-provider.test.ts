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
          ed: "150",
          rt: [{ ws: [{ cw: [{ w: "患者陈述合成测试内容。", wc: "0.96" }] }] }],
        },
      }),
    },
  ],
});

describe("Iflytek LFASR batch transcription", () => {
  it("signs with HMAC-SHA1 and parses medical lattice segments", () => {
    const signa = createIflytekLfasrSigna("appid1234", "secret1234", "1700000000");
    expect(signa).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(
      parseIflytekLfasrOrderResult(orderResult, 4_000),
    ).toEqual([
      {
        startMs: 0,
        endMs: 1_500,
        text: "患者陈述合成测试内容。",
        confidence: 0.96,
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
    const provider = new IflytekLfasrBatchTranscriptionProvider({
      credentials: {
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-api-key",
        apiSecret: "synthetic-api-secret",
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
              ed: "80",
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
});
