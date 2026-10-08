import {
  isKnowledgeSha256,
  knowledgeSourceLicenseMatches,
} from "./knowledge-provenance.js";
export const knowledgeSourceKinds = [
  "OFFICIAL",
  "CLASSIC",
  "SCHOOL_OF_THOUGHT",
  "INTERNAL",
  "PATIENT_EDUCATION",
  "SYNTHETIC_TEST_ONLY",
] as const;

export type KnowledgeSourceKind = (typeof knowledgeSourceKinds)[number];

export const knowledgeDocumentStatuses = [
  "PUBLISHED",
  "SUPERSEDED",
  "REVOKED",
] as const;

export type KnowledgeDocumentStatus =
  (typeof knowledgeDocumentStatuses)[number];

export const knowledgeLicenseKinds = [
  "SYNTHETIC_TEST_ONLY",
  "FIRST_PARTY_LICENSED",
  "NOT_LICENSED_FOR_REDISTRIBUTION",
] as const;

export type KnowledgeLicenseKind = (typeof knowledgeLicenseKinds)[number];

export const knowledgeSourceCatalogCopy = {
  notConfigured:
    "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
  stale:
    "已登记来源均已过期或被替代。新的建议不得默认引用，系统不会编造替代正文。",
  conflict:
    "同一知识域存在互相冲突的现行来源。系统并列展示出处，不融合成唯一结论。",
  insufficient: "来源缺少发布机构、版本、许可或适用范围，证据不足，予以弃答。",
  unavailable: "知识来源清单暂不可用。手工病历、开方、收费和发药仍可继续。",
  notPatientRecord: "知识来源属于知识层，不是患者病历。",
  noBodyCopied: "清单只保存出处元数据，不保存未授权全文。",
} as const;

export interface KnowledgeSourceRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  knowledgeDomain: string;
  sourceKind: KnowledgeSourceKind;
  title: string;
  publisher: string;
  version: string;
  publicationDate: string | null;
  effectiveDate: string | null;
  expiryDate: string | null;
  applicability: string;
  licenseKind: KnowledgeLicenseKind;
  sourceUrl: string | null;
  archiveReference: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  reviewer: string | null;
  reviewedAt?: string | null;
  licenseReference?: string | null;
  documentStatus: KnowledgeDocumentStatus;
  checksum: string | null;
  isPatientRecord: false;
}

export type KnowledgeSourceAbstentionCode =
  | "KNOWLEDGE_SOURCE_NOT_CONFIGURED"
  | "KNOWLEDGE_SOURCE_STALE"
  | "KNOWLEDGE_SOURCE_CONFLICT"
  | "KNOWLEDGE_SOURCE_INSUFFICIENT"
  | "KNOWLEDGE_SOURCE_UNAVAILABLE";

export interface KnowledgeSourceAbstention {
  code: KnowledgeSourceAbstentionCode;
  message: string;
}

export interface KnowledgeSourceCatalogView {
  state:
    | "ready"
    | "not-configured"
    | "stale"
    | "conflict"
    | "insufficient"
    | "unavailable";
  sources: KnowledgeSourceRecord[];
  abstention: KnowledgeSourceAbstention | null;
  isPatientRecord: false;
}

function hasRequiredProvenance(source: KnowledgeSourceRecord): boolean {
  return Boolean(
    source.publisher.trim() &&
    source.title.trim() &&
    source.version.trim() &&
    source.applicability.trim() &&
    knowledgeSourceLicenseMatches(source.sourceKind, source.licenseKind) &&
    source.reviewer?.trim() &&
    (source.sourceKind === "SYNTHETIC_TEST_ONLY" ||
      (source.licenseReference?.trim() &&
        source.reviewedAt &&
        Number.isFinite(Date.parse(source.reviewedAt)))) &&
    (source.sourceKind === "SYNTHETIC_TEST_ONLY"
      ? source.checksum?.trim()
      : isKnowledgeSha256(source.checksum?.replace(/^sha256:/, ""))) &&
    (source.sourceUrl?.trim() || source.archiveReference?.trim()),
  );
}

export function isCurrentKnowledgeSource(
  source: KnowledgeSourceRecord,
  now: Date,
): boolean {
  if (source.documentStatus !== "PUBLISHED") return false;
  for (const date of [
    source.publicationDate,
    source.effectiveDate,
    source.expiryDate,
    source.reviewedAt,
  ]) {
    if (date && !Number.isFinite(Date.parse(date))) return false;
  }
  if (
    [source.effectiveDate, source.publicationDate, source.reviewedAt].some(
      (date) => date && Date.parse(date) > now.getTime(),
    )
  )
    return false;
  if (source.licenseKind === "NOT_LICENSED_FOR_REDISTRIBUTION") return false;
  if (
    source.expiryDate &&
    new Date(source.expiryDate).getTime() <= now.getTime()
  ) {
    return false;
  }
  return true;
}

export function evaluateKnowledgeSourceCatalog(
  records: readonly KnowledgeSourceRecord[],
  now: Date = new Date(),
): KnowledgeSourceCatalogView {
  const scoped = records.filter((record) => record.isPatientRecord === false);
  if (scoped.length === 0) {
    return {
      state: "not-configured",
      sources: [],
      abstention: {
        code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
        message: knowledgeSourceCatalogCopy.notConfigured,
      },
      isPatientRecord: false,
    };
  }

  const current = scoped.filter((record) =>
    isCurrentKnowledgeSource(record, now),
  );
  if (current.length === 0) {
    return {
      state: "stale",
      sources: [...scoped],
      abstention: {
        code: "KNOWLEDGE_SOURCE_STALE",
        message: knowledgeSourceCatalogCopy.stale,
      },
      isPatientRecord: false,
    };
  }

  const incomplete = current.filter((record) => !hasRequiredProvenance(record));
  if (incomplete.length > 0) {
    return {
      state: "insufficient",
      sources: [...scoped],
      abstention: {
        code: "KNOWLEDGE_SOURCE_INSUFFICIENT",
        message: knowledgeSourceCatalogCopy.insufficient,
      },
      isPatientRecord: false,
    };
  }

  const domainChecksums = new Map<string, Set<string>>();
  for (const source of current) {
    const checksum = source.checksum ?? `${source.title}:${source.version}`;
    const existing = domainChecksums.get(source.knowledgeDomain) ?? new Set();
    existing.add(checksum);
    domainChecksums.set(source.knowledgeDomain, existing);
  }
  const hasConflict = [...domainChecksums.values()].some((set) => set.size > 1);
  if (hasConflict) {
    return {
      state: "conflict",
      sources: [...scoped],
      abstention: {
        code: "KNOWLEDGE_SOURCE_CONFLICT",
        message: knowledgeSourceCatalogCopy.conflict,
      },
      isPatientRecord: false,
    };
  }

  return {
    state: "ready",
    sources: current,
    abstention: null,
    isPatientRecord: false,
  };
}

export function publicKnowledgeSource(
  source: KnowledgeSourceRecord,
): Omit<KnowledgeSourceRecord, "tenantId" | "clinicId"> {
  const { tenantId, clinicId, ...visible } = source;
  void tenantId;
  void clinicId;
  return visible;
}
