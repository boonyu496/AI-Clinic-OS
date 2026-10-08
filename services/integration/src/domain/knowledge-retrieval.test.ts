import { describe, expect, it } from "vitest";
import { DeterministicKnowledgeEmbeddingProvider } from "../adapters/knowledge/deterministic-knowledge-embedding-provider.js";
import { defaultClinicKnowledgeProfile } from "./knowledge-profile.js";
import {
  cosineSimilarity,
  knowledgeQueryMayEmbed,
  mapPublishedIdentityToChunk,
  MIN_KNOWLEDGE_VECTOR_SCORE,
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
  licenseKind: "SYNTHETIC_TEST_ONLY",
  importedBy: "importer",
  reviewedBy: "doctor",
  reviewedAt: "2026-09-17T00:00:00Z",
  identity: {
    kind: "drug",
    code: "SYN-001",
    displayName: "合成示范西药",
    reviewStatus: "APPROVED",
  },
};

const officialDrug: PublishedKnowledgeIdentity = {
  ...drug,
  releaseId: "rel-official",
  sourceKind: "OFFICIAL",
  title: "官方西药参考",
  licenseKind: "OFFICIAL_PUBLIC_NOTICE",
  sourceProvenance: {
    purpose: "IDENTITY_ONLY",
    sourceFileSha256: "b".repeat(64),
    sourceUrl: "https://official.example/identity",
    versionLabel: "wp21-v1",
    licenseReference: "TEST NOTICE RECEIPT",
    allowedUse: "clinic-scoped-identity-fields",
  },
  publisher: "nmpa",
  identity: {
    kind: "drug",
    code: "OFF-001",
    displayName: "官方示范西药",
    reviewStatus: "APPROVED",
  },
};

const classicA: PublishedKnowledgeIdentity = {
  ...drug,
  releaseId: "rel-classic",
  sourceKind: "CLASSIC",
  title: "合成古籍夹具",
  licenseKind: "FIRST_PARTY_LICENSED",
  sourceProvenance: {
    purpose: "KNOWLEDGE_REFERENCE",
    sourceFileSha256: "c".repeat(64),
    sourceUrl: "https://licensed.example/reference",
    versionLabel: "wp21-v1",
    licenseReference: "TEST LICENSE RECEIPT",
    allowedUse: "clinic-scoped-reference",
  },
  identity: {
    kind: "classic",
    code: "SUWEN-01",
    displayName: "合成素问示范",
    reviewStatus: "APPROVED",
  },
};

const classicB: PublishedKnowledgeIdentity = {
  ...classicA,
  identity: {
    kind: "classic",
    code: "SHANGLUN-01",
    displayName: "合成伤寒示范",
    reviewStatus: "APPROVED",
  },
};

const classicC: PublishedKnowledgeIdentity = {
  ...classicA,
  identity: {
    kind: "classic",
    code: "LINGSHU-01",
    displayName: "合成灵枢示范",
    reviewStatus: "APPROVED",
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
      query: "示范",
      chunks: [
        chunkOf(classicA),
        chunkOf(classicB),
        chunkOf(classicC),
        chunkOf(officialDrug),
      ],
      profile: defaultClinicKnowledgeProfile,
    });
    expect(result.state).toBe("ready");
    expect(result.isL4).toBe(false);
    expect(result.assistanceOnly).toBe(true);
    expect(result.items[0]?.knowledgeDomain).toBe("KB-DRUG-OFFICIAL");
    expect(result.items[0]?.sourceType).toBe("OFFICIAL");
    expect(result.items[0]?.displayLabel).toBe("官方药品身份（非说明书）");
    expect(
      result.items.filter((item) => item.knowledgeDomain === "KB-TCM-CLASSICS"),
    ).toHaveLength(2);
    expect(result.items.at(-1)?.displayLabel).toBe("经典参考");
    expect(
      result.items.findIndex(
        (item) => item.knowledgeDomain === "KB-TCM-CLASSICS",
      ),
    ).toBeGreaterThan(
      result.items.findIndex(
        (item) => item.knowledgeDomain === "KB-DRUG-OFFICIAL",
      ),
    );
  });

  it("labels synthetic drugs as fixtures instead of official leaflets", () => {
    const result = retrieveKnowledge({
      query: "合成示范西药",
      chunks: [chunkOf(drug)],
    });
    expect(result.state).toBe("ready");
    expect(result.items[0]?.knowledgeDomain).toBe("KB-SYNTHETIC-TEST");
    expect(result.items[0]?.sourceType).toBe("SYNTHETIC_TEST_ONLY");
    expect(result.items[0]?.displayLabel).toBe("合成夹具（非官方出处）");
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

  it("abstains on vector-only weak or negative similarity", () => {
    const weak = retrieveKnowledge({
      query: "无关查询XYZ",
      queryEmbedding: [0.001, Math.sqrt(1 - 0.001 ** 2)],
      chunks: [chunkOf(drug, [1, 0])],
    });
    expect(weak.state).toBe("insufficient");
    expect(weak.items).toEqual([]);
    expect(weak.abstention?.code).toBe("INSUFFICIENT_EVIDENCE");

    const negative = retrieveKnowledge({
      query: "无关查询XYZ",
      queryEmbedding: [-1, 0],
      chunks: [chunkOf(drug, [1, 0])],
    });
    expect(negative.state).toBe("insufficient");
    expect(negative.items).toEqual([]);

    const strongVector = retrieveKnowledge({
      query: "无关查询XYZ",
      queryEmbedding: [1, 0],
      chunks: [chunkOf(drug, [1, 0])],
    });
    expect(strongVector.state).toBe("ready");
    expect(strongVector.items[0]?.vectorScore).toBeGreaterThanOrEqual(
      MIN_KNOWLEDGE_VECTOR_SCORE,
    );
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

  it("rejects patient-like queries from embedding", () => {
    expect(knowledgeQueryMayEmbed("合成示范西药")).toBe(true);
    expect(knowledgeQueryMayEmbed("张三 13800138000")).toBe(false);
    expect(knowledgeQueryMayEmbed("患者发热三天")).toBe(false);
  });
});
