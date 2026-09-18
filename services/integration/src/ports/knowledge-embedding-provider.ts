export interface KnowledgeEmbeddingProvider {
  readonly providerId: string;
  readonly model: string;
  readonly dimension: number;
  readonly isSyntheticTestOnly: boolean;
  embed(texts: readonly string[]): Promise<number[][]>;
}
