import type { KnowledgeRetrievalChunk } from "../domain/knowledge-retrieval.js";
import type { KnowledgeRetrievalChunkRepository } from "../ports/knowledge-retrieval-chunk-repository.js";
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";

interface ChunkRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  release_id: string;
  evidence_id: string;
  chunk_id: string;
  knowledge_domain: KnowledgeRetrievalChunk["knowledgeDomain"];
  identity_kind: KnowledgeRetrievalChunk["identityKind"];
  code: string;
  display_name: string;
  snippet: string;
  content_sha256: string;
  document_version: string;
  original_source: string;
  source_kind?: string;
  embedding_json: number[] | null;
  embedding_model: string | null;
  is_patient_record: boolean;
  is_l4_candidate: boolean;
}

export const listKnowledgeRetrievalChunksSql = `
SELECT id, tenant_id, clinic_id, release_id, evidence_id, chunk_id,
       knowledge_domain, identity_kind, code, display_name, snippet,
       content_sha256, document_version, original_source, embedding_json,
       embedding_model, is_patient_record, is_l4_candidate
  FROM knowledge_retrieval_chunk
 WHERE tenant_id = $1 AND clinic_id = $2
   AND is_patient_record = FALSE
   AND is_l4_candidate = FALSE
`;

export const deleteKnowledgeRetrievalChunksSql = `
DELETE FROM knowledge_retrieval_chunk
 WHERE tenant_id = $1 AND clinic_id = $2
`;

export const insertKnowledgeRetrievalChunkSql = `
INSERT INTO knowledge_retrieval_chunk (
  id, tenant_id, clinic_id, release_id, evidence_id, chunk_id,
  knowledge_domain, identity_kind, code, display_name, snippet,
  content_sha256, document_version, original_source, embedding_json,
  embedding_model, embedding_dimension, is_patient_record, is_l4_candidate
) VALUES (
  $1, $2, $3, $4, $5, $6,
  $7, $8, $9, $10, $11,
  $12, $13, $14, $15,
  $16, $17, FALSE, FALSE
)
`;

function mapRow(row: ChunkRow): KnowledgeRetrievalChunk | null {
  if (row.is_patient_record !== false || row.is_l4_candidate !== false) {
    return null;
  }
  return {
    id: row.id,
    evidenceId: row.evidence_id,
    chunkId: row.chunk_id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    releaseId: row.release_id,
    knowledgeDomain: row.knowledge_domain,
    identityKind: row.identity_kind,
    code: row.code,
    displayName: row.display_name,
    snippet: row.snippet,
    contentSha256: row.content_sha256,
    documentVersion: row.document_version,
    originalSource: row.original_source,
    sourceKind: row.source_kind || "UNKNOWN",
    embedding: Array.isArray(row.embedding_json) ? row.embedding_json : null,
    embeddingModel: row.embedding_model,
    isPatientRecord: false,
    isL4Candidate: false,
  };
}

export class PostgresKnowledgeRetrievalChunkRepository implements KnowledgeRetrievalChunkRepository {
  constructor(private readonly sql: TransactionalSqlExecutor) {}

  async listChunks(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeRetrievalChunk[]> {
    const result = await this.sql.query<ChunkRow>(
      listKnowledgeRetrievalChunksSql,
      [scope.tenantId, scope.clinicId],
    );
    return result.rows.flatMap((row) => {
      const mapped = mapRow(row);
      return mapped ? [mapped] : [];
    });
  }

  async replaceClinicChunks(input: {
    tenantId: string;
    clinicId: string;
    chunks: KnowledgeRetrievalChunk[];
  }): Promise<void> {
    await this.sql.transaction(async (trx) => {
      await trx.query(deleteKnowledgeRetrievalChunksSql, [
        input.tenantId,
        input.clinicId,
      ]);
      for (const chunk of input.chunks) {
        if (
          chunk.tenantId !== input.tenantId ||
          chunk.clinicId !== input.clinicId ||
          chunk.isPatientRecord !== false ||
          chunk.isL4Candidate !== false
        ) {
          continue;
        }
        await trx.query(insertKnowledgeRetrievalChunkSql, [
          chunk.id,
          chunk.tenantId,
          chunk.clinicId,
          chunk.releaseId,
          chunk.evidenceId,
          chunk.chunkId,
          chunk.knowledgeDomain,
          chunk.identityKind,
          chunk.code,
          chunk.displayName,
          chunk.snippet,
          chunk.contentSha256,
          chunk.documentVersion,
          chunk.originalSource,
          chunk.embedding,
          chunk.embeddingModel,
          chunk.embedding?.length ?? null,
        ]);
      }
    });
  }
}
