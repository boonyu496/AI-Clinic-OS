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
