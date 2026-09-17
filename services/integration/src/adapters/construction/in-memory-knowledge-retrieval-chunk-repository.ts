import type { KnowledgeRetrievalChunk } from "../../domain/knowledge-retrieval.js";
import type { KnowledgeRetrievalChunkRepository } from "../../ports/knowledge-retrieval-chunk-repository.js";

function cloneChunk(chunk: KnowledgeRetrievalChunk): KnowledgeRetrievalChunk {
  return {
    ...chunk,
    embedding: chunk.embedding ? [...chunk.embedding] : null,
    isPatientRecord: false,
    isL4Candidate: false,
  };
}

export class InMemoryKnowledgeRetrievalChunkRepository implements KnowledgeRetrievalChunkRepository {
  readonly chunks: KnowledgeRetrievalChunk[] = [];

  async listChunks(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeRetrievalChunk[]> {
    return this.chunks
      .filter(
        (chunk) =>
          chunk.tenantId === scope.tenantId &&
          chunk.clinicId === scope.clinicId &&
          chunk.isPatientRecord === false,
      )
      .map(cloneChunk);
  }

  async replaceClinicChunks(input: {
    tenantId: string;
    clinicId: string;
    chunks: KnowledgeRetrievalChunk[];
  }): Promise<void> {
    const remaining = this.chunks.filter(
      (chunk) =>
        chunk.tenantId !== input.tenantId || chunk.clinicId !== input.clinicId,
    );
    this.chunks.splice(0, this.chunks.length, ...remaining);
    for (const chunk of input.chunks) {
      if (
        chunk.tenantId !== input.tenantId ||
        chunk.clinicId !== input.clinicId ||
        chunk.isPatientRecord !== false ||
        chunk.isL4Candidate !== false
      ) {
        continue;
      }
      this.chunks.push(cloneChunk(chunk));
    }
  }
}
