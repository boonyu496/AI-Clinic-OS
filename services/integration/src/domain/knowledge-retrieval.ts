import {
  hasValidKnowledgeReleaseSource,
  type KnowledgeReleaseProvenance,
} from "./knowledge-provenance.js";
import {
  defaultClinicKnowledgeProfile,
  domainDisplayLabel,
  resolveKnowledgeDomain,
  type KnowledgeDomain,
  type KnowledgeProfile,
} from "./knowledge-profile.js";
import type { KnowledgeReviewIdentityRow } from "./knowledge-review.js";

export type KnowledgeIdentityKind = KnowledgeReviewIdentityRow["kind"];

export interface KnowledgeRetrievalChunk {
  id: string;
  evidenceId: string;
  chunkId: string;
  tenantId: string;
  clinicId: string;
  releaseId: string;
  knowledgeDomain: KnowledgeDomain;
  identityKind: KnowledgeIdentityKind;
  code: string;
  displayName: string;
  snippet: string;
  contentSha256: string;
  documentVersion: string;
  originalSource: string;
  sourceKind: string;
  licenseKind?: string;
  sourceFileSha256?: string | null;
  sourceUrl?: string | null;
  sourcePurpose?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  embedding: number[] | null;
  embeddingModel: string | null;
  isPatientRecord: false;
  isL4Candidate: false;
}

export interface KnowledgeEvidencePackItem {
  evidenceId: string;
  chunkId: string;
  knowledgeDomain: KnowledgeDomain;
  sourceType: string;
  licenseKind?: string;
  sourceFileSha256?: string | null;
  sourceUrl?: string | null;
  sourcePurpose?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  title: string;
  version: string;
  displayLabel: string;
  snippet: string;
  code: string;
  identityKind: KnowledgeIdentityKind;
  releaseId: string;
  contentSha256: string;
  originalSource: string;
  keywordScore: number;
  vectorScore: number | null;
  weightedScore: number;
  isL4Candidate: false;
  assistanceOnly: true;
}

export type KnowledgeRetrievalAbstentionCode =
  | "EMPTY_PUBLISHED_KNOWLEDGE"
  | "INSUFFICIENT_EVIDENCE"
  | "UNKNOWN_KNOWLEDGE_PROFILE"
  | "INVALID_KNOWLEDGE_QUERY";

export interface KnowledgeRetrievalResult {
  state: "ready" | "empty" | "insufficient";
  profile: Pick<KnowledgeProfile, "profileId" | "name">;
  items: KnowledgeEvidencePackItem[];
  abstention: {
    code: KnowledgeRetrievalAbstentionCode;
    message: string;
  } | null;
  retrievalMode: "HYBRID" | "KEYWORD_ONLY";
  embedding: {
    available: boolean;
    model: string | null;
    syntheticTestOnly: boolean;
  };
  isPatientRecord: false;
  isL4: false;
  assistanceOnly: true;
}

export interface PublishedKnowledgeIdentity {
  tenantId: string;
  clinicId: string;
  releaseId: string;
  sourceKind: string;
  title: string;
  versionLabel: string;
  publisher: string;
  contentSha256: string;
  licenseKind?: string;
  sourceProvenance?: KnowledgeReleaseProvenance | null;
  importedBy?: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  identity: KnowledgeReviewIdentityRow;
}

const KEYWORD_VECTOR_BLEND = { keyword: 0.4, vector: 0.6 } as const;
export const MIN_KNOWLEDGE_VECTOR_SCORE = 0.35;
const PATIENT_CONTEXT_QUERY =
  /患者|病历|就诊|身份证|手机号|1[3-9]\d{9}|\d{17}[\dXx]|\d{11,}/u;

export function isApprovedPublishedIdentity(
  identity: KnowledgeReviewIdentityRow,
): boolean {
  return identity.reviewStatus === "APPROVED";
}

export function knowledgeQueryMayEmbed(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) {
    return false;
  }
  return !PATIENT_CONTEXT_QUERY.test(trimmed);
}

function hasRetrievalEvidence(keyword: number, vector: number | null): boolean {
  if (keyword > 0) {
    return true;
  }
  return vector !== null && vector >= MIN_KNOWLEDGE_VECTOR_SCORE;
}

export function identityEmbeddingText(input: {
  identityKind: KnowledgeIdentityKind;
  code: string;
  displayName: string;
}): string {
  return `${input.identityKind} ${input.code} ${input.displayName}`.trim();
}

export function publishedEvidenceId(input: {
  releaseId: string;
  identityKind: KnowledgeIdentityKind;
  code: string;
}): string {
  return `${input.releaseId}:${input.identityKind}:${input.code}`;
}

export function mapPublishedIdentityToChunk(
  published: PublishedKnowledgeIdentity,
  embedding: number[] | null = null,
  embeddingModel: string | null = null,
): KnowledgeRetrievalChunk {
  const verified = hasValidKnowledgeReleaseSource(published, new Date(), true);
  const sourceKind = verified ? published.sourceKind : "UNVERIFIED";
  const evidenceId = publishedEvidenceId({
    releaseId: published.releaseId,
    identityKind: published.identity.kind,
    code: published.identity.code,
  });
  return {
    id: evidenceId,
    evidenceId,
    chunkId: `${evidenceId}:identity`,
    tenantId: published.tenantId,
    clinicId: published.clinicId,
    releaseId: published.releaseId,
    knowledgeDomain: resolveKnowledgeDomain({
      identityKind: published.identity.kind,
      sourceKind,
    }),
    identityKind: published.identity.kind,
    code: published.identity.code,
    displayName: published.identity.displayName,
    snippet: `${published.identity.displayName}（${published.identity.code}）`,
    contentSha256: published.contentSha256,
    documentVersion: published.versionLabel,
    originalSource: published.publisher || published.title,
    sourceKind,
    licenseKind: published.licenseKind ?? "UNVERIFIED",
    sourceFileSha256: published.sourceProvenance?.sourceFileSha256 ?? null,
    sourceUrl: published.sourceProvenance?.sourceUrl ?? null,
    sourcePurpose: published.sourceProvenance?.purpose ?? null,
    reviewedBy: published.reviewedBy ?? null,
    reviewedAt: published.reviewedAt ?? null,
    embedding,
    embeddingModel,
    isPatientRecord: false,
    isL4Candidate: false,
  };
}

export function cosineSimilarity(
  left: readonly number[],
  right: readonly number[],
): number | null {
  if (left.length === 0 || left.length !== right.length) {
    return null;
  }
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

export function keywordScore(
  query: string,
  chunk: KnowledgeRetrievalChunk,
): number {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return 0;
  }
  const haystack =
    `${chunk.code} ${chunk.displayName} ${chunk.snippet}`.toLowerCase();
  if (haystack.includes(normalizedQuery)) {
    return 1;
  }
  const tokens = normalizedQuery
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return 0;
  }
  const hits = tokens.filter((token) => haystack.includes(token)).length;
  return hits === 0 ? 0 : (hits / tokens.length) * 0.8;
}

function hybridBaseScore(keyword: number, vector: number | null): number {
  if (vector === null) {
    return keyword;
  }
  return (
    KEYWORD_VECTOR_BLEND.keyword * keyword +
    KEYWORD_VECTOR_BLEND.vector * Math.max(0, vector)
  );
}

function toEvidenceItem(
  chunk: KnowledgeRetrievalChunk,
  scores: {
    keywordScore: number;
    vectorScore: number | null;
    weightedScore: number;
  },
  profile: KnowledgeProfile,
): KnowledgeEvidencePackItem {
  return {
    evidenceId: chunk.evidenceId,
    chunkId: chunk.chunkId,
    knowledgeDomain: chunk.knowledgeDomain,
    sourceType: chunk.sourceKind,
    licenseKind: chunk.licenseKind ?? "UNVERIFIED",
    sourceFileSha256: chunk.sourceFileSha256 ?? null,
    sourceUrl: chunk.sourceUrl ?? null,
    sourcePurpose: chunk.sourcePurpose ?? null,
    reviewedBy: chunk.reviewedBy ?? null,
    reviewedAt: chunk.reviewedAt ?? null,
    title: chunk.displayName,
    version: chunk.documentVersion,
    displayLabel:
      chunk.sourceKind === "OFFICIAL" && chunk.sourcePurpose === "IDENTITY_ONLY"
        ? "官方药品身份（非说明书）"
        : domainDisplayLabel(chunk.knowledgeDomain, profile, chunk.sourceKind),
    snippet: chunk.snippet,
    code: chunk.code,
    identityKind: chunk.identityKind,
    releaseId: chunk.releaseId,
    contentSha256: chunk.contentSha256,
    originalSource: chunk.originalSource,
    keywordScore: scores.keywordScore,
    vectorScore: scores.vectorScore,
    weightedScore: scores.weightedScore,
    isL4Candidate: false,
    assistanceOnly: true,
  };
}

function applyDisplayRules(
  items: KnowledgeEvidencePackItem[],
  profile: KnowledgeProfile,
): KnowledgeEvidencePackItem[] {
  const classics = items
    .filter((item) => item.knowledgeDomain === "KB-TCM-CLASSICS")
    .sort((left, right) => right.weightedScore - left.weightedScore)
    .slice(0, profile.displayRules.maxClassicResults);
  const official = items
    .filter((item) => item.knowledgeDomain !== "KB-TCM-CLASSICS")
    .sort((left, right) => right.weightedScore - left.weightedScore);
  if (profile.displayRules.classicPosition === "AFTER_OFFICIAL") {
    return [...official, ...classics];
  }
  return [...official, ...classics];
}

export function retrieveKnowledge(input: {
  query: string;
  queryEmbedding?: number[] | null;
  chunks: readonly KnowledgeRetrievalChunk[];
  profile?: KnowledgeProfile;
  domainFilter?: KnowledgeDomain;
  embeddingModel?: string | null;
  syntheticTestOnly?: boolean;
}): KnowledgeRetrievalResult {
  const profile = input.profile ?? defaultClinicKnowledgeProfile;
  const query = input.query.trim();
  const retrievalMode =
    input.queryEmbedding && input.queryEmbedding.length > 0
      ? "HYBRID"
      : "KEYWORD_ONLY";
  const embeddingMeta = {
    available: retrievalMode === "HYBRID",
    model: input.embeddingModel ?? null,
    syntheticTestOnly: input.syntheticTestOnly === true,
  };

  if (!query) {
    return {
      state: "insufficient",
      profile: { profileId: profile.profileId, name: profile.name },
      items: [],
      abstention: {
        code: "INVALID_KNOWLEDGE_QUERY",
        message: "请输入检索词。系统不会编造知识出处。",
      },
      retrievalMode,
      embedding: embeddingMeta,
      isPatientRecord: false,
      isL4: false,
      assistanceOnly: true,
    };
  }

  const scored: KnowledgeEvidencePackItem[] = [];
  for (const chunk of input.chunks) {
    if (chunk.isPatientRecord !== false || chunk.isL4Candidate !== false) {
      continue;
    }
    if (input.domainFilter && chunk.knowledgeDomain !== input.domainFilter) {
      continue;
    }
    const keyword = keywordScore(query, chunk);
    const vector =
      input.queryEmbedding && chunk.embedding
        ? cosineSimilarity(input.queryEmbedding, chunk.embedding)
        : null;
    if (!hasRetrievalEvidence(keyword, vector)) {
      continue;
    }
    const weighted =
      hybridBaseScore(keyword, vector) *
      (profile.domainWeights[chunk.knowledgeDomain] ?? 0);
    if (weighted <= 0) {
      continue;
    }
    scored.push(
      toEvidenceItem(
        chunk,
        {
          keywordScore: keyword,
          vectorScore: vector,
          weightedScore: weighted,
        },
        profile,
      ),
    );
  }

  const items = applyDisplayRules(scored, profile);
  if (items.length === 0) {
    return {
      state: "insufficient",
      profile: { profileId: profile.profileId, name: profile.name },
      items: [],
      abstention: {
        code: "INSUFFICIENT_EVIDENCE",
        message:
          "本诊所现行知识参考中没有足够出处支持该检索。系统不会编造结果，请继续手工病历和开方。",
      },
      retrievalMode,
      embedding: embeddingMeta,
      isPatientRecord: false,
      isL4: false,
      assistanceOnly: true,
    };
  }

  return {
    state: "ready",
    profile: { profileId: profile.profileId, name: profile.name },
    items,
    abstention: null,
    retrievalMode,
    embedding: embeddingMeta,
    isPatientRecord: false,
    isL4: false,
    assistanceOnly: true,
  };
}

export function emptyPublishedKnowledgeResult(
  profile: KnowledgeProfile = defaultClinicKnowledgeProfile,
): KnowledgeRetrievalResult {
  return {
    state: "empty",
    profile: { profileId: profile.profileId, name: profile.name },
    items: [],
    abstention: {
      code: "EMPTY_PUBLISHED_KNOWLEDGE",
      message:
        "本诊所还没有已审核发布的知识参考。请先完成知识审核，或继续手工病历和开方。",
    },
    retrievalMode: "KEYWORD_ONLY",
    embedding: { available: false, model: null, syntheticTestOnly: false },
    isPatientRecord: false,
    isL4: false,
    assistanceOnly: true,
  };
}
