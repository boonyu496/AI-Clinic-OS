import { createHash } from "node:crypto";
import type { KnowledgeEmbeddingProvider } from "../../ports/knowledge-embedding-provider.js";

export const SYNTHETIC_KNOWLEDGE_EMBEDDING_DIMENSION = 32;
export const SYNTHETIC_KNOWLEDGE_EMBEDDING_MODEL = "synthetic-hash-v1";

export class DeterministicKnowledgeEmbeddingProvider implements KnowledgeEmbeddingProvider {
  readonly providerId = "deterministic-hash";
  readonly model = SYNTHETIC_KNOWLEDGE_EMBEDDING_MODEL;
  readonly dimension = SYNTHETIC_KNOWLEDGE_EMBEDDING_DIMENSION;
  readonly isSyntheticTestOnly = true;

  async embed(texts: readonly string[]): Promise<number[][]> {
    return texts.map((text) => unitVectorFromText(text, this.dimension));
  }
}

export function unitVectorFromText(text: string, dimension: number): number[] {
  const digest = createHash("sha256").update(text).digest();
  const vector = Array.from({ length: dimension }, (_, index) => {
    const value = digest[index % digest.length] ?? 0;
    return value / 127.5 - 1;
  });
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
}
