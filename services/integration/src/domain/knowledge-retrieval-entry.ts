import { hasValidKnowledgeReleaseSource } from "./knowledge-provenance.js";
import {
  defaultClinicKnowledgeProfile,
  isKnowledgeDomain,
  resolveKnowledgeProfile,
  type KnowledgeDomain,
} from "./knowledge-profile.js";
import {
  emptyPublishedKnowledgeResult,
  identityEmbeddingText,
  isApprovedPublishedIdentity,
  knowledgeQueryMayEmbed,
  mapPublishedIdentityToChunk,
  retrieveKnowledge,
  type KnowledgeRetrievalChunk,
  type KnowledgeRetrievalResult,
  type PublishedKnowledgeIdentity,
} from "./knowledge-retrieval.js";
import type { KnowledgeEmbeddingProvider } from "../ports/knowledge-embedding-provider.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { KnowledgeRetrievalChunkRepository } from "../ports/knowledge-retrieval-chunk-repository.js";

export async function listPublishedKnowledgeIdentities(
  repository: KnowledgeReferenceCatalogRepository,
  scope: { tenantId: string; clinicId: string },
): Promise<PublishedKnowledgeIdentity[]> {
  const releases = await repository.listReleases(scope);
  const published: PublishedKnowledgeIdentity[] = [];
  for (const release of releases) {
    if (release.status !== "ACTIVE" || release.reviewStatus !== "APPROVED") {
      continue;
    }
    if (
      release.tenantId !== scope.tenantId ||
      release.clinicId !== scope.clinicId
    ) {
      continue;
    }
    if (!hasValidKnowledgeReleaseSource(release, new Date(), true)) continue;
    const identityRows = await repository.listIdentityRows({
      tenantId: scope.tenantId,
      clinicId: scope.clinicId,
      releaseId: release.id,
      reviewStatus: "APPROVED",
    });
    for (const identity of identityRows) {
      if (!isApprovedPublishedIdentity(identity)) {
        continue;
      }
      published.push({
        tenantId: release.tenantId,
        clinicId: release.clinicId,
        releaseId: release.id,
        sourceKind: release.sourceKind,
        title: release.title,
        versionLabel: release.versionLabel,
        publisher: release.publisher,
        contentSha256: release.contentSha256,
        licenseKind: release.licenseKind,
        sourceProvenance: release.sourceProvenance ?? null,
        importedBy: release.importedBy,
        reviewedBy: release.reviewedBy,
        reviewedAt: release.reviewedAt,
        identity,
      });
    }
  }
  return published;
}

export async function buildPublishedRetrievalChunks(input: {
  catalog: KnowledgeReferenceCatalogRepository;
  chunkRepository?: KnowledgeRetrievalChunkRepository;
  embeddingProvider?: KnowledgeEmbeddingProvider;
  tenantId: string;
  clinicId: string;
}): Promise<KnowledgeRetrievalChunk[]> {
  const published = await listPublishedKnowledgeIdentities(input.catalog, {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const stored = input.chunkRepository
    ? await input.chunkRepository.listChunks({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
      })
    : [];
  const storedByEvidence = new Map(
    stored
      .filter(
        (chunk) =>
          chunk.tenantId === input.tenantId &&
          chunk.clinicId === input.clinicId &&
          chunk.isPatientRecord === false,
      )
      .map((chunk) => [chunk.evidenceId, chunk]),
  );
  const chunks = published.map((row) => {
    const mapped = mapPublishedIdentityToChunk(row);
    const existing = storedByEvidence.get(mapped.evidenceId);
    if (existing?.embedding && existing.embedding.length > 0) {
      return {
        ...mapped,
        embedding: existing.embedding,
        embeddingModel: existing.embeddingModel,
      };
    }
    return mapped;
  });
  if (!input.embeddingProvider) {
    return chunks;
  }
  const missing = chunks.filter((chunk) => !chunk.embedding);
  if (missing.length === 0) {
    return chunks;
  }
  const vectors = await embedKnowledgeTexts(
    input.embeddingProvider,
    missing.map((chunk) =>
      identityEmbeddingText({
        identityKind: chunk.identityKind,
        code: chunk.code,
        displayName: chunk.displayName,
      }),
    ),
  );
  if (!vectors) {
    return chunks;
  }
  const byEvidence = new Map(
    missing.map((chunk, index) => [chunk.evidenceId, vectors[index] ?? null]),
  );
  return chunks.map((chunk) => {
    const generated = byEvidence.get(chunk.evidenceId);
    if (!generated) {
      return chunk;
    }
    return {
      ...chunk,
      embedding: generated,
      embeddingModel: input.embeddingProvider?.model ?? null,
    };
  });
}

export async function searchClinicPublishedKnowledge(input: {
  tenantId: string;
  clinicId: string;
  query: string;
  profileId?: string;
  domain?: string;
  catalog: KnowledgeReferenceCatalogRepository;
  chunkRepository?: KnowledgeRetrievalChunkRepository;
  embeddingProvider?: KnowledgeEmbeddingProvider;
}): Promise<KnowledgeRetrievalResult> {
  const profile = resolveKnowledgeProfile(input.profileId);
  if (!profile) {
    return {
      ...emptyPublishedKnowledgeResult(defaultClinicKnowledgeProfile),
      state: "insufficient",
      abstention: {
        code: "UNKNOWN_KNOWLEDGE_PROFILE",
        message: "未知知识权重配置。系统不会编造检索结果。",
      },
    };
  }
  let domainFilter: KnowledgeDomain | undefined;
  if (input.domain) {
    if (!isKnowledgeDomain(input.domain)) {
      return {
        ...emptyPublishedKnowledgeResult(profile),
        state: "insufficient",
        abstention: {
          code: "INSUFFICIENT_EVIDENCE",
          message: "未知知识域过滤条件。系统不会跨域编造出处。",
        },
      };
    }
    domainFilter = input.domain;
  }
  const chunks = await buildPublishedRetrievalChunks({
    catalog: input.catalog,
    ...(input.chunkRepository
      ? { chunkRepository: input.chunkRepository }
      : {}),
    ...(input.embeddingProvider
      ? { embeddingProvider: input.embeddingProvider }
      : {}),
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  if (chunks.length === 0) {
    return emptyPublishedKnowledgeResult(profile);
  }
  let queryEmbedding: number[] | null = null;
  if (input.embeddingProvider && knowledgeQueryMayEmbed(input.query)) {
    const vectors = await embedKnowledgeTexts(input.embeddingProvider, [
      input.query.trim(),
    ]);
    queryEmbedding = vectors?.[0] ?? null;
  }
  return retrieveKnowledge({
    query: input.query,
    queryEmbedding,
    chunks,
    profile,
    ...(domainFilter ? { domainFilter } : {}),
    embeddingModel: input.embeddingProvider?.model ?? null,
    syntheticTestOnly: input.embeddingProvider?.isSyntheticTestOnly === true,
  });
}

export async function indexClinicPublishedKnowledge(input: {
  tenantId: string;
  clinicId: string;
  catalog: KnowledgeReferenceCatalogRepository;
  chunkRepository: KnowledgeRetrievalChunkRepository;
  embeddingProvider: KnowledgeEmbeddingProvider;
}): Promise<{ indexed: number; isPatientRecord: false; isL4: false }> {
  const published = await listPublishedKnowledgeIdentities(input.catalog, {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const vectors = published.length
    ? await input.embeddingProvider.embed(
        published.map((row) =>
          identityEmbeddingText({
            identityKind: row.identity.kind,
            code: row.identity.code,
            displayName: row.identity.displayName,
          }),
        ),
      )
    : [];
  const chunks = published.map((row, index) =>
    mapPublishedIdentityToChunk(
      row,
      vectors[index] ?? null,
      input.embeddingProvider.model,
    ),
  );
  await input.chunkRepository.replaceClinicChunks({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    chunks,
  });
  return { indexed: chunks.length, isPatientRecord: false, isL4: false };
}

async function embedKnowledgeTexts(
  provider: KnowledgeEmbeddingProvider,
  texts: readonly string[],
): Promise<number[][] | null> {
  if (texts.length === 0) {
    return [];
  }
  try {
    return await provider.embed(texts);
  } catch {
    return null;
  }
}
