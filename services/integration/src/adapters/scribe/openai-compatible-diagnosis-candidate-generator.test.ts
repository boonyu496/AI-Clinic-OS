import { describe, expect, it, vi } from "vitest";
import { OpenAiCompatibleDiagnosisCandidateGenerator } from "./openai-compatible-diagnosis-candidate-generator.js";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OpenAiCompatibleDiagnosisCandidateGenerator", () => {
  it("returns impression names and drops a prohibited medication payload", async () => {
    const fetchImplementation = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  impressions: [
                    {
                      name: "急性上呼吸道感染",
                      evidenceQuote: "咳嗽3天",
                      field: "subjective",
                    },
                  ],
                }),
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  impressions: [
                    {
                      name: "建议用药头孢",
                      evidenceQuote: "咳嗽3天",
                      field: "subjective",
                    },
                  ],
                }),
              },
            },
          ],
        }),
      );

    const generator = new OpenAiCompatibleDiagnosisCandidateGenerator({
      vendor: "DEEPSEEK",
      apiKey: "test-key",
      endpoint: "https://api.deepseek.com/v1",
      fetchImplementation,
      endpointPolicy: { skipDnsResolution: true },
    });

    await expect(
      generator.generate({
        correlationId: "c-1",
        subjective: "咳嗽3天",
        objective: "咽充血",
        facts: { vitals: [] },
      }),
    ).resolves.toMatchObject({
      payload: {
        impressions: [{ name: "急性上呼吸道感染" }],
      },
    });

    await expect(
      generator.generate({
        correlationId: "c-2",
        subjective: "咳嗽3天",
        objective: "咽充血",
        facts: { vitals: [] },
      }),
    ).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
  });

  it("falls back to deepseek-chat when a custom model is rejected with HTTP 400", async () => {
    const fetchImplementation = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String((init as { body: string }).body)) as {
        model?: string;
      };
      if (body.model !== "deepseek-chat") {
        return new Response(JSON.stringify({ error: { code: "invalid_request_error" } }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                impressions: [
                  {
                    name: "牙龈炎",
                    evidenceQuote: "牙龈肿发黑",
                    field: "objective",
                  },
                ],
              }),
            },
          },
        ],
      });
    });

    const generator = new OpenAiCompatibleDiagnosisCandidateGenerator({
      vendor: "DEEPSEEK",
      apiKey: "test-key",
      endpoint: "https://api.deepseek.com/v1",
      model: "deepseek-v4-flash",
      fetchImplementation,
      endpointPolicy: { skipDnsResolution: true },
    });

    await expect(
      generator.generate({
        correlationId: "c-3",
        subjective: "牙齿痛还流血",
        objective: "牙龈肿发黑",
        facts: { vitals: [] },
      }),
    ).resolves.toMatchObject({
      model: "deepseek-v4-flash",
      payload: { impressions: [{ name: "牙龈炎" }] },
    });
    expect(fetchImplementation.mock.calls.some((call) => {
      const body = JSON.parse(String((call[1] as { body: string }).body)) as {
        model?: string;
      };
      return body.model === "deepseek-chat";
    })).toBe(true);
  });
});
