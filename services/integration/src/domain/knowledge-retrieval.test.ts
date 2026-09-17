import { describe, expect, it } from "vitest";
import { DeterministicKnowledgeEmbeddingProvider } from "../adapters/knowledge/deterministic-knowledge-embedding-provider.js";
import { defaultClinicKnowledgeProfile } from "./knowledge-profile.js";
import {
  cosineSimilarity,
  mapPublishedIdentityToChunk,
  retrieveKnowledge,
  type KnowledgeRetrievalChunk,
  type PublishedKnowledgeIdentity,
} from "./knowledge-retrieval.js";

const drug: PublishedKnowledgeIdentity = {
  tenantId: "ten_a",
  clinicId: "cli_a",
  releaseId: "rel-drug",
  sourceKind: "SYNTHETIC_TEST_ONLY",
  title: "合成西药夹具",
  versionLabel: "wp21-v1",
  publisher: "synthetic",
  contentSha256: "a".repeat(64),
  identity: { kind: "drug", code: "SYN-001", displayName: "合成示范西药" },
};

const classicA: PublishedKnowledgeIdentity = {
  ...drug,
  releaseId: "rel-classic",
  sourceKind: "CLASSIC",
  title: "合成古籍夹具",
  identity: { kind: "classic", code: "SUWEN-01", displayName: "合成素问示范" },
};

const classicB: PublishedKnowledgeIdentity = {
  ...classicA,
  identity: {
    kind: "classic",
    code: "SHANGLUN-01",
    displayName: "合成伤寒示范",
  },
};

const classicC: PublishedKnowledgeIdentity = {
  ...classicA,
  identity: {
    kind: "classic",
    code: "LINGSHU-01",
    displayName: "合成灵枢示范",
  },
};

function chunkOf(
  published: PublishedKnowledgeIdentity,
  embedding: number[] | null = null,
): KnowledgeRetrievalChunk {
  return mapPublishedIdentityToChunk(
    published,
    embedding,
    embedding ? "synthetic-hash-v1" : null,
  );
}

describe("knowledge retrieval", () => {
  it("ranks official identity above classics and caps classic results", () => {
    const result = retrieveKnowledge({
      query: "合成",
      chunks: [
        chunkOf(classicA),
        chunkOf(classicB),
        chunkOf(classicC),
        chunkOf(drug),
      ],
      profile: defaultClinicKnowledgeProfile,
    });
    expect(result.state).toBe("ready");
    expect(result.isL4).toBe(false);
    expect(result.assistanceOnly).toBe(true);
    expect(result.items[0]?.knowledgeDomain).toBe("KB-DRUG-OFFICIAL");
    expect(
      result.items.filter((item) => item.knowledgeDomain === "KB-TCM-CLASSICS"),
    ).toHaveLength(2);
    expect(result.items.at(-1)?.displayLabel).toBe("经典参考");
    expect(
      result.items.some((item) => item.knowledgeDomain === "KB-TCM-CLASSICS"),
    ).toBe(true);
    const firstClassic = result.items.find(
      (item) => item.knowledgeDomain === "KB-TCM-CLASSICS",
    );
    expect(
      result.items.findIndex(
        (item) => item.evidenceId === firstClassic?.evidenceId,
      ),
    ).toBeGreaterThan(
      result.items.findIndex(
        (item) => item.knowledgeDomain === "KB-DRUG-OFFICIAL",
      ),
    );
  });

  it("uses hybrid vector scores when embeddings exist and abstains without hits", async () => {
    const embeddings = new DeterministicKnowledgeEmbeddingProvider();
    const identityText = "drug SYN-001 合成示范西药";
    const [queryVector, drugVector] = await embeddings.embed([
      identityText,
      identityText,
    ]);
    const hybrid = retrieveKnowledge({
      query: "合成示范西药",
      queryEmbedding: queryVector,
      chunks: [chunkOf(drug, drugVector ?? null)],
      embeddingModel: embeddings.model,
      syntheticTestOnly: true,
    });
    expect(hybrid.retrievalMode).toBe("HYBRID");
    expect(hybrid.items[0]?.vectorScore).toBeGreaterThan(0.2);
    expect(hybrid.embedding.syntheticTestOnly).toBe(true);

    const missed = retrieveKnowledge({
      query: "不存在的知识编码XYZ",
      chunks: [chunkOf(drug)],
    });
    expect(missed.state).toBe("insufficient");
    expect(missed.abstention?.code).toBe("INSUFFICIENT_EVIDENCE");
    expect(missed.items).toEqual([]);
  });

  it("drops patient or L4 chunks and does not invent cosine on mismatched vectors", () => {
    const patientChunk = {
      ...chunkOf(drug),
      isPatientRecord: true,
    } as unknown as KnowledgeRetrievalChunk;
    const l4Chunk = {
      ...chunkOf(classicA),
      isL4Candidate: true,
    } as unknown as KnowledgeRetrievalChunk;
    const result = retrieveKnowledge({
      query: "合成",
      chunks: [patientChunk, l4Chunk],
    });
    expect(result.items).toEqual([]);
    expect(cosineSimilarity([1, 0], [1])).toBeNull();
  });
});
