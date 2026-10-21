/**
 * 平台通用知识与诊所私有知识的作用域边界（ADR-057）。
 * 平台临床分发使用原生许可作用域，不把诊所授权或页码升格为平台共享许可。
 */

import { createHash } from "node:crypto";
import { isKnowledgeSha256 } from "./knowledge-provenance.js";

export type KnowledgeOwnershipScope = "PLATFORM" | "CLINIC";

export type PlatformKnowledgeSourceKind =
  | "PHARMACOPOEIA"
  | "OFFICIAL_GUIDANCE"
  | "CLASSIC"
  | "PRODUCT_INSTRUCTION"
  | "UNKNOWN";

export type PlatformLicenseStatus =
  | "MISSING"
  | "AUTHORIZED"
  | "EXPIRED"
  | "UNKNOWN";

export type PlatformPublicationStatus =
  | "DRAFT"
  | "APPROVED"
  | "ACTIVE"
  | "SUPERSEDED"
  | "REVOKED";

export type PlatformReviewStatus = "UNREVIEWED" | "APPROVED" | "REJECTED";

export type PlatformEligibilityEventKind =
  | "REVOKED"
  | "LICENSE_INVALIDATED"
  | "SUPERSEDED";

/** 平台版本独立许可作用域；不得由诊所授权推导 PLATFORM_SHARED。 */
export type PlatformLicenseScope =
  | "PLATFORM_SHARED"
  | "CLINIC_ONLY"
  | "UNKNOWN";

export type PlatformKnowledgeScopeCode =
  | "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC"
  | "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN"
  | "PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE";

type Failed = { ok: false; code: PlatformKnowledgeScopeCode; message: string };

export interface PlatformInstructionUsabilityInput {
  knowledgeScope: KnowledgeOwnershipScope;
  sourceKind: PlatformKnowledgeSourceKind;
  publicationStatus: PlatformPublicationStatus;
  reviewStatus: PlatformReviewStatus;
  licenseStatus: PlatformLicenseStatus;
  licenseKind: string | null;
  /** 平台共享许可作用域；缺省/未知/诊所专用均不可临床分发。 */
  licenseScope: PlatformLicenseScope | null;
  /** 独立许可凭据引用；不得用 sourceLocator（页码章节）代替。 */
  licenseReference: string | null;
  instructionText: string | null;
  validUntil: string | null;
  versionLabel: string | null;
  contentSha256: string | null;
  sourceUri: string | null;
  /** 出处页码/章节位置，不是许可凭据。 */
  sourceLocator: string | null;
  importedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  currentlyEligible?: boolean;
  nowIso: string;
}

export function isProductInstructionSourceKind(
  sourceKind: PlatformKnowledgeSourceKind,
): boolean {
  return sourceKind === "PRODUCT_INSTRUCTION";
}

export function isPlatformInstructionCurrentlyEligible(
  events: readonly {
    eventKind: PlatformEligibilityEventKind;
    effectiveAt: string;
  }[],
  nowIso: string,
): boolean {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return false;
  return !events.some((event) => {
    const at = Date.parse(event.effectiveAt);
    return (
      Number.isFinite(at) &&
      at <= now &&
      (event.eventKind === "REVOKED" ||
        event.eventKind === "LICENSE_INVALIDATED" ||
        event.eventKind === "SUPERSEDED")
    );
  });
}

function requiredText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * 实际原始 UTF8 正文字节与声明 contentSha256 绑定；不靠 trim/仅形状/伪造布尔。
 */
function matchesInstructionContentSha256(
  instructionText: string,
  contentSha256: string | null,
): boolean {
  if (!isKnowledgeSha256(contentSha256)) return false;
  const digest = createHash("sha256")
    .update(instructionText, "utf8")
    .digest("hex");
  return digest === contentSha256;
}

/**
 * 平台共享许可：显式允许表，沿用既有 FIRST_PARTY_LICENSED 产品说明书语义。
 * 不以非空/未知字符串推导许可；合成、公告身份、诊所自撰等不得升格为平台临床分发。
 */
function hasPlatformSharedLicense(input: PlatformInstructionUsabilityInput): boolean {
  if (input.licenseScope !== "PLATFORM_SHARED") return false;
  if (!requiredText(input.licenseReference)) return false;
  return input.licenseKind === "FIRST_PARTY_LICENSED";
}

function hasNeutralIdentityFields(input: PlatformInstructionUsabilityInput): boolean {
  return [
    input.approvalNumber,
    input.genericName,
    input.dosageForm,
    input.strength,
    input.manufacturer,
    input.versionLabel,
  ].every((value) => requiredText(value));
}

function hasIndependentPlatformReview(
  input: PlatformInstructionUsabilityInput,
  now: Date,
): boolean {
  if (!requiredText(input.importedBy) || !requiredText(input.reviewedBy)) {
    return false;
  }
  if (input.importedBy!.trim() === input.reviewedBy!.trim()) return false;
  if (!requiredText(input.reviewedAt)) return false;
  const reviewedAt = Date.parse(input.reviewedAt!);
  return Number.isFinite(reviewedAt) && reviewedAt <= now.getTime();
}

/**
 * 平台原生临床可用性：中立 hash/身份 + 独立 PLATFORM_SHARED 许可引用。
 * 不调用、不伪造旧诊所 knowledge-provenance allowedUse。
 */
export function isClinicallyUsablePlatformInstruction(
  input: PlatformInstructionUsabilityInput,
): boolean {
  if (input.knowledgeScope !== "PLATFORM") return false;
  if (!isProductInstructionSourceKind(input.sourceKind)) return false;
  if (input.publicationStatus !== "ACTIVE") return false;
  if (input.reviewStatus !== "APPROVED") return false;
  if (input.licenseStatus !== "AUTHORIZED") return false;
  if (!hasPlatformSharedLicense(input)) return false;
  if (
    typeof input.instructionText !== "string" ||
    input.instructionText.trim().length === 0
  ) {
    return false;
  }
  if (input.currentlyEligible === false) return false;
  if (
    !matchesInstructionContentSha256(
      input.instructionText,
      input.contentSha256,
    )
  ) {
    return false;
  }
  if (!hasNeutralIdentityFields(input)) return false;
  if (!requiredText(input.sourceUri) || /unverified|synthetic/i.test(input.sourceUri!)) {
    return false;
  }
  if (!requiredText(input.sourceLocator)) return false;
  if (input.validUntil) {
    const until = Date.parse(input.validUntil);
    const now = Date.parse(input.nowIso);
    if (!Number.isFinite(until) || !Number.isFinite(now) || now > until) {
      return false;
    }
  }
  const now = new Date(input.nowIso);
  if (!hasIndependentPlatformReview(input, now)) return false;
  return true;
}

export function clinicalPlatformInstructionOrAbstain(
  input: PlatformInstructionUsabilityInput,
):
  | { ok: true; instructionText: string; clinicallyUsable: true }
  | Failed {
  if (!isClinicallyUsablePlatformInstruction(input)) {
    return {
      ok: false,
      code: "PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE",
      message:
        "缺平台共享许可引用、来源位置、独立审查或未发布的说明书不得临床分发；诊所专用许可与页码不能推导平台共享。",
    };
  }
  return {
    ok: true,
    instructionText: input.instructionText!.trim(),
    clinicallyUsable: true,
  };
}

export function rejectClinicPlatformPublish(): Failed {
  return {
    ok: false,
    code: "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC",
    message: "普通诊所不能发布或改写平台通用说明书。",
  };
}

export function rejectClinicSupplementWriteback(): Failed {
  return {
    ok: false,
    code: "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN",
    message: "诊所私有补充不得回写平台通用版本。",
  };
}

export function defaultDraftPlatformMetadata(): {
  knowledgeScope: "PLATFORM";
  sourceKind: "PRODUCT_INSTRUCTION";
  versionLabel: null;
  instructionText: null;
  licenseStatus: "MISSING";
  licenseKind: null;
  licenseScope: "UNKNOWN";
  licenseReference: null;
  validUntil: null;
  publicationStatus: "DRAFT";
  reviewStatus: "UNREVIEWED";
  sourceUri: null;
  sourceLocator: null;
  importedBy: null;
  reviewedBy: null;
  reviewedAt: null;
} {
  return {
    knowledgeScope: "PLATFORM",
    sourceKind: "PRODUCT_INSTRUCTION",
    versionLabel: null,
    instructionText: null,
    licenseStatus: "MISSING",
    licenseKind: null,
    licenseScope: "UNKNOWN",
    licenseReference: null,
    validUntil: null,
    publicationStatus: "DRAFT",
    reviewStatus: "UNREVIEWED",
    sourceUri: null,
    sourceLocator: null,
    importedBy: null,
    reviewedBy: null,
    reviewedAt: null,
  };
}
