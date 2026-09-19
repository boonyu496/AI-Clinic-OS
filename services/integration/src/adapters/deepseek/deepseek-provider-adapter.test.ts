import { describe, expect, it, vi } from "vitest";
import {
  DeepSeekProviderAdapter,
  deepSeekChatCompletionsUrl,
} from "./deepseek-provider-adapter.js";

function createAdapter(fetchImplementation: typeof fetch) {
  return new DeepSeekProviderAdapter({
    apiKey: "synthetic-test-key-not-a-real-secret",
    baseUrl: "https://api.deepseek.example",
    timeoutMs: 5_000,
    fetchImplementation,
  });
}

const request = {
  runId: "run-synthetic-1",
  syntheticNarrative:
    "Synthetic test only: patient reports cough for two days; no medication information provided.",
  model: "deepseek-chat",
  promptVersion: "ai-note-structuring-v1" as const,
  correlationId: "corr-synthetic-1",
};

describe("DeepSeekProviderAdapter", () => {
  it("sends a server-side JSON-only request and returns a strict factual candidate", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  schemaVersion: "ai-note-draft-v1",
                  subjective: "Reports cough for two days.",
                  objective: null,
                  limitations: ["No medication information was provided."],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const adapter = createAdapter(fetchImplementation);

    const result = await adapter.generateStructuredDraft(request);

    expect(result.candidate.subjective).toBe("Reports cough for two days.");
    expect(result.candidate.objective).toBeNull();
    expect(result.candidate.limitations).toEqual([
      "No medication information was provided.",
    ]);
    const [, init] = fetchImplementation.mock.calls[0] ?? [];
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer synthetic-test-key-not-a-real-secret",
      "Content-Type": "application/json",
    });
    expect(String(init?.body)).toContain(
      '"response_format":{"type":"json_object"}',
    );
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toBe(
      "https://api.deepseek.example/chat/completions",
    );
  });

  it("keeps an OpenAI-compatible /v1 base path when calling chat completions", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  schemaVersion: "ai-note-draft-v1",
                  subjective: "Reports cough for two days.",
                  objective: null,
                  limitations: ["No medication information was provided."],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const adapter = new DeepSeekProviderAdapter({
      apiKey: "synthetic-test-key-not-a-real-secret",
      baseUrl: "https://api.deepseek.com/v1",
      timeoutMs: 5_000,
      fetchImplementation,
    });
    await adapter.generateStructuredDraft(request);
    expect(String(fetchImplementation.mock.calls[0]?.[0])).toBe(
      "https://api.deepseek.com/v1/chat/completions",
    );
  });

  it("does not append chat/completions twice when the stored endpoint is already the chat URL", () => {
    expect(
      deepSeekChatCompletionsUrl(
        "https://api.deepseek.com/v1/chat/completions",
      ),
    ).toBe("https://api.deepseek.com/v1/chat/completions");
  });

  it("normalizes an omitted null objective field without accepting additional fields", async () => {
    const adapter = createAdapter(
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    schemaVersion: "ai-note-draft-v1",
                    subjective: "Reports dry cough for two days.",
                    limitations: ["No examination information was provided."],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await adapter.generateStructuredDraft(request);

    expect(result.candidate.objective).toBeNull();
    expect(result.candidate.subjective).toBe("Reports dry cough for two days.");
  });

  it("maps provider rate limiting to a retryable provider failure", async () => {
    const adapter = createAdapter(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("", { status: 429 })),
    );

    await expect(
      adapter.generateStructuredDraft(request),
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
    });
  });

  it("maps timeout aborts to a retryable timeout failure", async () => {
    const adapter = createAdapter(
      vi
        .fn<typeof fetch>()
        .mockRejectedValue(new DOMException("", "TimeoutError")),
    );

    await expect(
      adapter.generateStructuredDraft(request),
    ).rejects.toMatchObject({
      code: "TIMEOUT",
      retryable: true,
    });
  });

  it("blocks malformed model JSON instead of creating a candidate", async () => {
    const adapter = createAdapter(
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              { finish_reason: "stop", message: { content: "not-json" } },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      adapter.generateStructuredDraft(request),
    ).rejects.toMatchObject({
      code: "INVALID_OUTPUT",
      retryable: false,
    });
  });

  it("blocks diagnosis, treatment, medication and dose fields even when JSON is valid", async () => {
    const adapter = createAdapter(
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    schemaVersion: "ai-note-draft-v1",
                    subjective: "Reports cough.",
                    objective: null,
                    limitations: [],
                    diagnosis: "Not allowed",
                    medication: "Not allowed",
                    dose: "Not allowed",
                    treatment: "Not allowed",
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(
      adapter.generateStructuredDraft(request),
    ).rejects.toMatchObject({
      code: "INVALID_OUTPUT",
      retryable: false,
    });
  });
});
