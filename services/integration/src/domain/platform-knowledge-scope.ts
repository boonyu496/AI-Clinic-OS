/**
 * 平台通用知识与诊所私有知识的作用域边界（ADR-057）。
 * 不发明许可，不把诊所补充升格为平台权威。
 */

import {
  canUseDrugInstructionSource,
  hasIndependentDrugInstructionReview,
  type KnowledgeReleaseSource,
} from "./knowledge-provenance.js";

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
  instructionText: string | null;
  validUntil: string | null;
  versionLabel: string | null;
  contentSha256: string | null;
  sourceUri: string | null;
  sourceLocator: string | null;
  importedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  /** 0084 负向事件后当前是否仍有效；缺省 true。 */
  currentlyEligible?: boolean;
  nowIso: string;
}

/** 药典/古籍/指南不得因状态旗标升格为药品说明书剂量。 */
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

function toProvenanceRelease(
  input: PlatformInstructionUsabilityInput,
): KnowledgeReleaseSource | null {
  if (
    !input.versionLabel?.trim() ||
    !input.contentSha256 ||
    !input.sourceUri?.trim() ||
    !input.sourceLocator?.trim() ||
    !input.licenseKind?.trim()
  ) {
    return null;
  }
  return {
    sourceKind: "INTERNAL",
    licenseKind: input.licenseKind,
    title: input.genericName,
    publisher: input.manufacturer,
    versionLabel: input.versionLabel.trim(),
    contentSha256: input.contentSha256,
    importedBy: input.importedBy ?? undefined,
    reviewedBy: input.reviewedBy,
    reviewedAt: input.reviewedAt,
    sourceProvenance: {
      purpose: "STRUCTURED_DRUG_INSTRUCTION",
      sourceFileSha256: input.contentSha256,
      sourceUrl: input.sourceUri.trim(),
      versionLabel: input.versionLabel.trim(),
      licenseReference: input.sourceLocator.trim(),
      allowedUse: "clinic-scoped-structured-fields",
      expiryDate: input.validUntil,
      productLinks: [
        {
          genericName: input.genericName,
          approvalNumber: input.approvalNumber,
          dosageForm: input.dosageForm,
          strength: input.strength,
          manufacturer: input.manufacturer,
        },
      ],
    },
  };
}

export function isClinicallyUsablePlatformInstruction(
  input: PlatformInstructionUsabilityInput,
): boolean {
  if (input.knowledgeScope !== "PLATFORM") return false;
  if (!isProductInstructionSourceKind(input.sourceKind)) return false;
  if (input.publicationStatus !== "ACTIVE") return false;
  if (input.reviewStatus !== "APPROVED") return false;
  if (input.licenseStatus !== "AUTHORIZED") return false;
  if (input.licenseKind === "UNKNOWN" || !input.licenseKind?.trim()) return false;
  if (
    typeof input.instructionText !== "string" ||
    input.instructionText.trim().length === 0
  ) {
    return false;
  }
  if (input.currentlyEligible === false) return false;
  if (input.validUntil) {
    const until = Date.parse(input.validUntil);
    const now = Date.parse(input.nowIso);
    if (!Number.isFinite(until) || !Number.isFinite(now) || now > until) {
      return false;
    }
  }
  const release = toProvenanceRelease(input);
  if (!release) return false;
  const now = new Date(input.nowIso);
  if (!canUseDrugInstructionSource(release, now)) return false;
  if (!hasIndependentDrugInstructionReview(input, release, now)) return false;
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
        "缺合法正文、来源/许可引用、独立审查或未发布的平台说明书不得作为临床可用内容返回；药典/古籍/指南不作药品说明书剂量。",
    };
  }
  return {
    ok: true,
    instructionText: input.instructionText!.trim(),
    clinicallyUsable: true,
  };
}

/** 普通诊所不得发布或改写平台通用版本。 */
export function rejectClinicPlatformPublish(): Failed {
  return {
    ok: false,
    code: "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC",
    message: "普通诊所不能发布或改写平台通用说明书。",
  };
}

/** 诊所私有补充不得回写平台行。 */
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
