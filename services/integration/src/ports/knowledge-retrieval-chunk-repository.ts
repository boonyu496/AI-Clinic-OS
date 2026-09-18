import type { KnowledgeRetrievalChunk } from "../domain/knowledge-retrieval.js";

export interface KnowledgeRetrievalChunkRepository {
  listChunks(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeRetrievalChunk[]>;
  replaceClinicChunks(input: {
    tenantId: string;
    clinicId: string;
    chunks: KnowledgeRetrievalChunk[];
  }): Promise<void>;
}
