import { describe, expect, it, vi } from "vitest";
import type { KnowledgeRetrievalChunk } from "../domain/knowledge-retrieval.js";
import type { SqlExecutor } from "./encounter-note-repository.js";
import {
  PostgresKnowledgeRetrievalChunkRepository,
  deleteKnowledgeRetrievalChunksSql,
  insertKnowledgeRetrievalChunkSql,
  listKnowledgeRetrievalChunksSql,
} from "./knowledge-retrieval-chunk-repository.js";

const chunk: KnowledgeRetrievalChunk = {
  id: "rel-1:drug:SYN-001",
  evidenceId: "rel-1:drug:SYN-001",
  chunkId: "rel-1:drug:SYN-001:identity",
  tenantId: "ten_a",
  clinicId: "cli_a",
  releaseId: "aaaaaaaa-1111-4111-8111-111111111111",
  knowledgeDomain: "KB-DRUG-OFFICIAL",
  identityKind: "drug",
  code: "SYN-001",
  displayName: "合成示范西药",
  snippet: "合成示范西药（SYN-001）",
  contentSha256: "a".repeat(64),
  documentVersion: "wp21-v1",
  originalSource: "synthetic",
  sourceKind: "SYNTHETIC_TEST_ONLY",
  embedding: [0.1, 0.2],
  embeddingModel: "synthetic-hash-v1",
  isPatientRecord: false,
  isL4Candidate: false,
};

describe("PostgresKnowledgeRetrievalChunkRepository", () => {
  it("scopes list and replace SQL by tenant and clinic and skips patient rows", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          id: chunk.id,
          tenant_id: "ten_a",
          clinic_id: "cli_a",
          release_id: chunk.releaseId,
          evidence_id: chunk.evidenceId,
          chunk_id: chunk.chunkId,
          knowledge_domain: chunk.knowledgeDomain,
          identity_kind: chunk.identityKind,
          code: chunk.code,
          display_name: chunk.displayName,
          snippet: chunk.snippet,
          content_sha256: chunk.contentSha256,
          document_version: chunk.documentVersion,
          original_source: chunk.originalSource,
          embedding_json: chunk.embedding,
          embedding_model: chunk.embeddingModel,
          is_patient_record: false,
          is_l4_candidate: false,
        },
        {
          id: "patient",
          tenant_id: "ten_a",
          clinic_id: "cli_a",
          release_id: chunk.releaseId,
          evidence_id: "patient",
          chunk_id: "patient",
          knowledge_domain: chunk.knowledgeDomain,
          identity_kind: chunk.identityKind,
          code: "P",
          display_name: "patient",
          snippet: "patient",
          content_sha256: chunk.contentSha256,
          document_version: chunk.documentVersion,
          original_source: chunk.originalSource,
          embedding_json: null,
          embedding_model: null,
          is_patient_record: true,
          is_l4_candidate: false,
        },
      ],
    });
    const repository = new PostgresKnowledgeRetrievalChunkRepository({
      query,
      transaction: async (work) => work({ query } as SqlExecutor),
    });

    const listed = await repository.listChunks({
      tenantId: "ten_a",
      clinicId: "cli_a",
    });
    expect(query.mock.calls[0]?.[0]).toBe(listKnowledgeRetrievalChunksSql);
    expect(query.mock.calls[0]?.[1]).toEqual(["ten_a", "cli_a"]);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.evidenceId).toBe(chunk.evidenceId);
    expect(listed[0]?.isPatientRecord).toBe(false);

    await repository.replaceClinicChunks({
      tenantId: "ten_a",
      clinicId: "cli_a",
      chunks: [
        chunk,
        { ...chunk, tenantId: "ten_b", clinicId: "cli_b", id: "other" },
      ],
    });
    expect(query.mock.calls[1]?.[0]).toBe(deleteKnowledgeRetrievalChunksSql);
    expect(query.mock.calls[1]?.[1]).toEqual(["ten_a", "cli_a"]);
    expect(query.mock.calls[2]?.[0]).toBe(insertKnowledgeRetrievalChunkSql);
    expect(query.mock.calls[2]?.[1]?.slice(1, 4)).toEqual([
      "ten_a",
      "cli_a",
      chunk.releaseId,
    ]);
    expect(
      query.mock.calls.filter(
        (call) => call[0] === insertKnowledgeRetrievalChunkSql,
      ),
    ).toHaveLength(1);
  });
});
