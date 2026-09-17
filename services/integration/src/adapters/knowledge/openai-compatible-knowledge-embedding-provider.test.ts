import { describe, expect, it, vi } from "vitest";
import { OpenAiCompatibleKnowledgeEmbeddingProvider } from "./openai-compatible-knowledge-embedding-provider.js";

describe("OpenAiCompatibleKnowledgeEmbeddingProvider", () => {
  it("fails closed without credentials and validates embedding shape", async () => {
    expect(
      () =>
        new OpenAiCompatibleKnowledgeEmbeddingProvider({
          baseUrl: "",
          apiKey: "",
          model: "text-embedding-3-small",
          dimension: 8,
        }),
    ).toThrow(/缺少基址或密钥/);

    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ index: 0, embedding: [1, 2] }],
      }),
    });
    const provider = new OpenAiCompatibleKnowledgeEmbeddingProvider({
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      model: "text-embedding-3-small",
      dimension: 8,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(provider.embed(["合成示范西药"])).rejects.toThrow(
      /维度或数值无法校验/,
    );
  });
});
