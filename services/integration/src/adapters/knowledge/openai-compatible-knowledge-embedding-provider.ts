import type { KnowledgeEmbeddingProvider } from "../../ports/knowledge-embedding-provider.js";

export class KnowledgeEmbeddingConfigurationError extends Error {
  readonly code = "KNOWLEDGE_EMBEDDING_UNAVAILABLE";

  constructor(message: string) {
    super(message);
    this.name = "KnowledgeEmbeddingConfigurationError";
  }
}

export class OpenAiCompatibleKnowledgeEmbeddingProvider implements KnowledgeEmbeddingProvider {
  readonly providerId = "openai-compatible";
  readonly isSyntheticTestOnly = false;
  readonly model: string;
  readonly dimension: number;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: {
    baseUrl: string;
    apiKey: string;
    model: string;
    dimension: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) {
    const baseUrl = options.baseUrl.trim();
    const apiKey = options.apiKey.trim();
    if (!baseUrl || !apiKey) {
      throw new KnowledgeEmbeddingConfigurationError(
        "知识向量适配器缺少基址或密钥，不得猜测 embedding。",
      );
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.model = options.model;
    this.dimension = options.dimension;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/embeddings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model: this.model, input: [...texts] }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new KnowledgeEmbeddingConfigurationError(
          "知识向量提供方返回失败，已降级为仅关键词检索。",
        );
      }
      const payload = (await response.json()) as {
        data?: Array<{ embedding?: unknown; index?: number }>;
      };
      if (
        !Array.isArray(payload.data) ||
        payload.data.length !== texts.length
      ) {
        throw new KnowledgeEmbeddingConfigurationError(
          "知识向量提供方响应无法校验。",
        );
      }
      return payload.data
        .slice()
        .sort((left, right) => (left.index ?? 0) - (right.index ?? 0))
        .map((row) => {
          const embedding = row.embedding;
          if (
            !Array.isArray(embedding) ||
            embedding.length !== this.dimension ||
            embedding.some(
              (value) => typeof value !== "number" || !Number.isFinite(value),
            )
          ) {
            throw new KnowledgeEmbeddingConfigurationError(
              "知识向量维度或数值无法校验。",
            );
          }
          return embedding as number[];
        });
    } finally {
      clearTimeout(timer);
    }
  }
}
