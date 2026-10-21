/**
 * ACI-0479 platform pharmacopoeia / official guidance / classic provenance catalog.
 * Metadata and ownership only — not product instructions, dose text, or publication API.
 */

import { isKnowledgeSha256 } from "./knowledge-provenance.js";
import {
  isPlatformInstructionCurrentlyEligible,
  type PlatformEligibilityEventKind,
  type PlatformLicenseScope,
  type PlatformLicenseStatus,
  type PlatformPublicationStatus,
  type PlatformReviewStatus,
} from "./platform-knowledge-scope.js";

export const platformCatalogSourceKinds = [
  "PHARMACOPOEIA",
  "OFFICIAL_GUIDANCE",
  "CLASSIC",
] as const;

export type PlatformCatalogSourceKind =
  (typeof platformCatalogSourceKinds)[number];

export const platformKnowledgeSourceCopy = {
  notConfigured:
    "平台尚未登记可展示的药典、官方指南或古籍来源。系统不会编造正文或说明书剂量。",
  stale:
    "已登记平台来源均已过期、草稿或被撤回。新的建议不得默认引用，系统不会编造替代正文。",
  conflict:
    "同一规范平台来源存在互相冲突的现行版本。系统并列展示出处，不自动择新，不融合成唯一结论，也不冒充产品说明书。",
  insufficient:
    "平台来源缺少共享许可、独立审查、出处哈希或适用范围，证据不足，予以弃答。",
  unavailable: "平台通用来源清单暂不可用。本诊所已登记来源与手工接诊仍可继续。",
  categoryNotInstruction:
    "药典、官方指南与古籍保持类别展示，不转成具体药品说明书或剂量。",
  notPatientRecord: "平台知识来源属于知识层，不是患者病历。",
} as const;

export type PlatformKnowledgeSourceAbstentionCode =
  | "PLATFORM_KNOWLEDGE_SOURCE_NOT_CONFIGURED"
  | "PLATFORM_KNOWLEDGE_SOURCE_STALE"
  | "PLATFORM_KNOWLEDGE_SOURCE_CONFLICT"
  | "PLATFORM_KNOWLEDGE_SOURCE_INSUFFICIENT"
  | "PLATFORM_KNOWLEDGE_SOURCE_UNAVAILABLE";

export interface PlatformKnowledgeSourceAbstention {
  code: PlatformKnowledgeSourceAbstentionCode;
  message: string;
}

export interface PlatformKnowledgeSourceVersion {
  sourceId: string;
  versionId: string;
  sourceKind: PlatformCatalogSourceKind;
  title: string;
  publisher: string;
  versionLabel: string;
  effectiveDate: string | null;
  validUntil: string | null;
  applicability: string;
  contentSha256: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  /** Displayable provenance link only — not a license grant. */
  sourceUrl: string | null;
  licenseKind: string | null;
  licenseScope: PlatformLicenseScope | null;
  /** Private credential reference — never returned in public projection. */
  licenseReference: string | null;
  licenseStatus: PlatformLicenseStatus;
  reviewStatus: PlatformReviewStatus;
  publicationStatus: PlatformPublicationStatus;
  importedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** When false, append-only invalidation already removed eligibility. */
  currentlyEligible?: boolean;
  /** Synthetic fixture rows must stay marked; never production publication. */
  isSyntheticTestOnly: boolean;
}

/** Explicit public allowlist — no body, dose, private license archive, or paths. */
export interface PublicPlatformKnowledgeSource {
  sourceId: string;
  versionId: string;
  sourceKind: PlatformCatalogSourceKind;
  title: string;
  publisher: string;
  versionLabel: string;
  effectiveDate: string | null;
  validUntil: string | null;
  applicability: string;
  contentSha256: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  sourceUrl: string | null;
  licenseKind: string | null;
  licenseScope: PlatformLicenseScope | null;
  licenseStatus: PlatformLicenseStatus;
  reviewStatus: PlatformReviewStatus;
  publicationStatus: PlatformPublicationStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  ownershipScope: "PLATFORM";
  isPatientRecord: false;
  isSyntheticTestOnly: boolean;
}

export interface PlatformKnowledgeSourceCatalogView {
  state:
    | "ready"
    | "not-configured"
    | "stale"
    | "conflict"
    | "insufficient"
    | "unavailable";
  sources: PublicPlatformKnowledgeSource[];
  abstention: PlatformKnowledgeSourceAbstention | null;
  ownershipScope: "PLATFORM";
  isPatientRecord: false;
}

function requiredText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function isCatalogSourceKind(
  value: string,
): value is PlatformCatalogSourceKind {
  return (platformCatalogSourceKinds as readonly string[]).includes(value);
}

/**
 * Platform shared license for catalog metadata: explicit allowlist only.
 * Synthetic/test-only markers are never production-eligible.
 * Official web pages, page numbers, or admin identity never invent a grant.
 */
function hasPlatformSharedCatalogLicense(
  source: PlatformKnowledgeSourceVersion,
): boolean {
  if (source.isSyntheticTestOnly) return false;
  if (source.licenseKind === "SYNTHETIC_TEST_ONLY") return false;
  if (source.licenseScope !== "PLATFORM_SHARED") return false;
  if (!requiredText(source.licenseReference)) return false;
  return source.licenseKind === "FIRST_PARTY_LICENSED";
}

/**
 * Public-display provenance locator only: parsed HTTP(S), no userinfo,
 * no local/file/UNC/drive paths. Does not fetch; never echoes private locators.
 */
export function isPublicHttpDisplayLocator(
  value: string | null | undefined,
): boolean {
  if (!requiredText(value)) return false;
  const trimmed = value!.trim();
  if (/^(file:|[a-zA-Z]:[\\/]|\\\\)/i.test(trimmed)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username !== "" || parsed.password !== "") return false;
  return requiredText(parsed.hostname);
}

function publicDisplaySourceUrl(value: string | null): string | null {
  return isPublicHttpDisplayLocator(value) ? value!.trim() : null;
}

function hasIndependentReview(
  source: PlatformKnowledgeSourceVersion,
  now: Date,
): boolean {
  if (!requiredText(source.importedBy) || !requiredText(source.reviewedBy)) {
    return false;
  }
  if (source.importedBy!.trim() === source.reviewedBy!.trim()) return false;
  if (!requiredText(source.reviewedAt)) return false;
  const reviewedAt = Date.parse(source.reviewedAt!);
  return Number.isFinite(reviewedAt) && reviewedAt <= now.getTime();
}

function hasProvenanceBasics(source: PlatformKnowledgeSourceVersion): boolean {
  if (
    !requiredText(source.sourceId) ||
    !requiredText(source.versionId) ||
    !requiredText(source.title) ||
    !requiredText(source.publisher) ||
    !requiredText(source.versionLabel) ||
    !requiredText(source.applicability)
  ) {
    return false;
  }
  if (!isKnowledgeSha256(source.contentSha256)) return false;
  if (!isPublicHttpDisplayLocator(source.sourceUrl)) return false;
  if (
    /unverified|synthetic-production|synthetic|fixture|test-only/i.test(
      source.sourceUrl!,
    )
  ) {
    return false;
  }
  return true;
}

export function isReadyPlatformKnowledgeSource(
  source: PlatformKnowledgeSourceVersion,
  now: Date = new Date(),
): boolean {
  if (!requiredText(source.sourceId) || !requiredText(source.versionId)) {
    return false;
  }
  if (!isCatalogSourceKind(source.sourceKind)) return false;
  if (source.publicationStatus !== "ACTIVE") return false;
  if (source.reviewStatus !== "APPROVED") return false;
  if (source.licenseStatus !== "AUTHORIZED") return false;
  if (source.currentlyEligible === false) return false;
  if (!hasPlatformSharedCatalogLicense(source)) return false;
  if (!hasProvenanceBasics(source)) return false;
  if (!hasIndependentReview(source, now)) return false;

  for (const date of [
    source.effectiveDate,
    source.validUntil,
    source.reviewedAt,
  ]) {
    if (date && !Number.isFinite(Date.parse(date))) return false;
  }
  if (
    source.effectiveDate &&
    Date.parse(source.effectiveDate) > now.getTime()
  ) {
    return false;
  }
  if (source.validUntil) {
    const until = Date.parse(source.validUntil);
    if (!Number.isFinite(until) || until <= now.getTime()) return false;
  }
  return true;
}

export function publicPlatformKnowledgeSource(
  source: PlatformKnowledgeSourceVersion,
): PublicPlatformKnowledgeSource {
  return {
    sourceId: source.sourceId,
    versionId: source.versionId,
    sourceKind: source.sourceKind,
    title: source.title,
    publisher: source.publisher,
    versionLabel: source.versionLabel,
    effectiveDate: source.effectiveDate,
    validUntil: source.validUntil,
    applicability: source.applicability,
    contentSha256: source.contentSha256,
    chapter: source.chapter,
    pageOrParagraph: source.pageOrParagraph,
    sourceUrl: publicDisplaySourceUrl(source.sourceUrl),
    licenseKind: source.licenseKind,
    licenseScope: source.licenseScope,
    licenseStatus: source.licenseStatus,
    reviewStatus: source.reviewStatus,
    publicationStatus: source.publicationStatus,
    reviewedBy: source.reviewedBy,
    reviewedAt: source.reviewedAt,
    ownershipScope: "PLATFORM",
    isPatientRecord: false,
    isSyntheticTestOnly: source.isSyntheticTestOnly,
  };
}

export function evaluatePlatformKnowledgeSourceCatalog(
  records: readonly PlatformKnowledgeSourceVersion[],
  now: Date = new Date(),
): PlatformKnowledgeSourceCatalogView {
  const catalog = records.filter((record) =>
    isCatalogSourceKind(record.sourceKind),
  );

  if (catalog.length === 0) {
    return {
      state: "not-configured",
      sources: [],
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: platformKnowledgeSourceCopy.notConfigured,
      },
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    };
  }

  const ready = catalog.filter((record) =>
    isReadyPlatformKnowledgeSource(record, now),
  );
  if (ready.length === 0) {
    const anyPublishedAttempt = catalog.some(
      (record) =>
        record.publicationStatus === "ACTIVE" ||
        record.publicationStatus === "APPROVED" ||
        record.publicationStatus === "SUPERSEDED" ||
        record.publicationStatus === "REVOKED",
    );
    const insufficient = catalog.some(
      (record) =>
        record.publicationStatus === "ACTIVE" &&
        record.reviewStatus === "APPROVED" &&
        (!hasPlatformSharedCatalogLicense(record) ||
          !hasProvenanceBasics(record) ||
          !hasIndependentReview(record, now)),
    );
    if (insufficient) {
      return {
        state: "insufficient",
        sources: [],
        abstention: {
          code: "PLATFORM_KNOWLEDGE_SOURCE_INSUFFICIENT",
          message: platformKnowledgeSourceCopy.insufficient,
        },
        ownershipScope: "PLATFORM",
        isPatientRecord: false,
      };
    }
    return {
      state: anyPublishedAttempt ? "stale" : "not-configured",
      sources: [],
      abstention: {
        code: anyPublishedAttempt
          ? "PLATFORM_KNOWLEDGE_SOURCE_STALE"
          : "PLATFORM_KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: anyPublishedAttempt
          ? platformKnowledgeSourceCopy.stale
          : platformKnowledgeSourceCopy.notConfigured,
      },
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    };
  }

  const incomplete = ready.filter(
    (record) =>
      !hasProvenanceBasics(record) || !hasIndependentReview(record, now),
  );
  if (incomplete.length > 0) {
    return {
      state: "insufficient",
      sources: [],
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_INSUFFICIENT",
        message: platformKnowledgeSourceCopy.insufficient,
      },
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    };
  }

  const identitiesByCanonicalSource = new Map<string, Set<string>>();
  for (const source of ready) {
    const identity =
      source.contentSha256 ?? `${source.versionId}:${source.versionLabel}`;
    const existing =
      identitiesByCanonicalSource.get(source.sourceId) ?? new Set();
    existing.add(identity);
    identitiesByCanonicalSource.set(source.sourceId, existing);
  }
  const hasConflict = [...identitiesByCanonicalSource.values()].some(
    (set) => set.size > 1,
  );
  if (hasConflict) {
    return {
      state: "conflict",
      sources: ready.map(publicPlatformKnowledgeSource),
      abstention: {
        code: "PLATFORM_KNOWLEDGE_SOURCE_CONFLICT",
        message: platformKnowledgeSourceCopy.conflict,
      },
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    };
  }

  return {
    state: "ready",
    sources: ready.map(publicPlatformKnowledgeSource),
    abstention: null,
    ownershipScope: "PLATFORM",
    isPatientRecord: false,
  };
}

export function unavailablePlatformKnowledgeSourceCatalog(
  message: string = platformKnowledgeSourceCopy.unavailable,
): PlatformKnowledgeSourceCatalogView {
  return {
    state: "unavailable",
    sources: [],
    abstention: {
      code: "PLATFORM_KNOWLEDGE_SOURCE_UNAVAILABLE",
      message,
    },
    ownershipScope: "PLATFORM",
    isPatientRecord: false,
  };
}

export function applyPlatformSourceEligibility(
  events: readonly {
    eventKind: PlatformEligibilityEventKind;
    effectiveAt: string;
  }[],
  nowIso: string,
): boolean {
  return isPlatformInstructionCurrentlyEligible(events, nowIso);
}

export type {
  PlatformEligibilityEventKind,
  PlatformLicenseScope,
  PlatformLicenseStatus,
  PlatformPublicationStatus,
  PlatformReviewStatus,
};
