import { describe, expect, it, vi } from "vitest";
import { ScribeNoteDraftGeneratorError } from "../../ports/scribe-note-draft-generator.js";
import { OpenAiCompatibleNoteDraftGenerator } from "./openai-compatible-note-draft-generator.js";

const input = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  transcriptId: "transcript-1",
  correlationId: "11111111-1111-4111-8111-111111111111",
  spans: [
    {
      id: "span-1",
      speaker: "PATIENT" as const,
      text: "患者陈述合成测试内容。",
      uncertainty: "NONE" as const,
    },
  ],
};

describe("OpenAI-compatible note draft generator", () => {
  it("maps a domestic DeepSeek-style response into a draft-only chief complaint", async () => {
    const fetchImplementation = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                chiefComplaint: "患者陈述合成测试内容。",
                exam: null,
                limitations: [],
              }),
            },
          },
        ],
      }),
    });
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "DEEPSEEK",
      apiKey: "synthetic-deepseek-key",
      endpoint: "https://llm.example.cn/v1",
      model: "deepseek-chat",
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
    });
    const result = await generator.generate(input);
    expect(result).toMatchObject({
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      provider: "DEEPSEEK",
      model: "deepseek-chat",
    });
    expect(result.fields[0]).toMatchObject({
      field: "CHIEF_COMPLAINT",
      text: "患者陈述合成测试内容。",
      sourceSpanIds: ["span-1"],
    });
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toBe(
      "https://llm.example.cn/v1/chat/completions",
    );
    expect(fetchImplementation.mock.calls[0]?.[1]).toMatchObject({
      redirect: "error",
    });
    expect(
      JSON.parse(String(fetchImplementation.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 400,
    });
    expect(
      JSON.parse(String(fetchImplementation.mock.calls[0]?.[1]?.body)),
    ).not.toHaveProperty("thinking");
  });

  it("accepts a markdown-fenced JSON object from the model", async () => {
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "DEEPSEEK",
      apiKey: "synthetic-deepseek-key",
      endpoint: "https://llm.example.cn/v1",
      fetchImplementation: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content:
                  "```json\n{\"chiefComplaint\":\"咳嗽两天\",\"exam\":null,\"limitations\":[]}\n```",
              },
            },
          ],
        }),
      }) as unknown as typeof fetch,
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
    });
    const result = await generator.generate(input);
    expect(result.fields[0]).toMatchObject({
      field: "CHIEF_COMPLAINT",
      text: "咳嗽两天",
    });
  });

  it("retries a DeepSeek HTTP 400 without thinking or json_object", async () => {
    const success = {
      ok: true,
      json: async () => ({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                chiefComplaint: "咳嗽两天",
                exam: null,
                limitations: [],
              }),
            },
          },
        ],
      }),
    };
    const rejected = {
      ok: false,
      status: 400,
      json: async () => ({ error: { code: "invalid_request_error" } }),
    };
    const fetchImplementation = vi
      .fn()
      .mockResolvedValueOnce(rejected)
      .mockResolvedValueOnce(rejected)
      .mockResolvedValueOnce(success);
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "DEEPSEEK",
      apiKey: "synthetic-deepseek-key",
      endpoint: "https://llm.example.cn/v1",
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
    });
    const result = await generator.generate(input);
    expect(result.fields[0]?.text).toBe("咳嗽两天");
    expect(fetchImplementation).toHaveBeenCalledTimes(3);
    expect(
      JSON.parse(String(fetchImplementation.mock.calls[2]?.[1]?.body)),
    ).not.toHaveProperty("response_format");
  });

  it("falls back to deepseek-chat when a custom model is rejected with HTTP 400", async () => {
    const fetchImplementation = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init.body)) as { model?: string };
      if (body.model !== "deepseek-chat") {
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: { code: "invalid_request_error" } }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  chiefComplaint: "咳嗽两天",
                  exam: null,
                  limitations: [],
                }),
              },
            },
          ],
        }),
      };
    });
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "DEEPSEEK",
      apiKey: "synthetic-deepseek-key",
      endpoint: "https://llm.example.cn/v1",
      model: "deepseek-v4-flash",
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
    });
    const result = await generator.generate(input);
    expect(result.fields[0]?.text).toBe("咳嗽两天");
    expect(
      JSON.parse(
        String(
          fetchImplementation.mock.calls[
            fetchImplementation.mock.calls.length - 1
          ]?.[1]?.body,
        ),
      ).model,
    ).toBe("deepseek-chat");
  });

  it("does not hide a forbidden endpoint behind the generic unavailable error", async () => {
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "DEEPSEEK",
      apiKey: "synthetic-deepseek-key",
      endpoint: "https://evil.example/v1",
      fetchImplementation: vi.fn() as unknown as typeof fetch,
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
    });
    await expect(generator.generate(input)).rejects.toMatchObject({
      code: "PROVIDER_ENDPOINT_FORBIDDEN",
    });
  });

  it("rejects diagnostic output and keeps the manual workflow", async () => {
    const generator = new OpenAiCompatibleNoteDraftGenerator({
      vendor: "OPENAI_COMPATIBLE",
      apiKey: "synthetic-llm-key",
      endpoint: "https://llm.example.cn/v1",
      endpointPolicy: { allowedCustomHosts: ["llm.example.cn"] },
      fetchImplementation: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  chiefComplaint: "诊断为高血压。",
                  exam: null,
                }),
              },
            },
          ],
        }),
      }) as unknown as typeof fetch,
    });
    await expect(generator.generate(input)).rejects.toBeInstanceOf(
      ScribeNoteDraftGeneratorError,
    );
  });
});
