/**
 * 平台通用知识与诊所私有知识的作用域边界（ADR-057）。
 * 不发明许可，不把诊所补充升格为平台权威。
 */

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

export type PlatformKnowledgeScopeCode =
  | "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC"
  | "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN"
  | "PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE";

type Failed = { ok: false; code: PlatformKnowledgeScopeCode; message: string };

export function isClinicallyUsablePlatformInstruction(input: {
  knowledgeScope: KnowledgeOwnershipScope;
  publicationStatus: PlatformPublicationStatus;
  reviewStatus: PlatformReviewStatus;
  licenseStatus: PlatformLicenseStatus;
  instructionText: string | null;
  validUntil: string | null;
  nowIso: string;
}): boolean {
  if (input.knowledgeScope !== "PLATFORM") return false;
  if (input.publicationStatus !== "ACTIVE") return false;
  if (input.reviewStatus !== "APPROVED") return false;
  if (input.licenseStatus !== "AUTHORIZED") return false;
  if (
    typeof input.instructionText !== "string" ||
    input.instructionText.trim().length === 0
  ) {
    return false;
  }
  if (input.validUntil) {
    const until = Date.parse(input.validUntil);
    const now = Date.parse(input.nowIso);
    if (!Number.isFinite(until) || !Number.isFinite(now) || now > until) {
      return false;
    }
  }
  return true;
}

export function clinicalPlatformInstructionOrAbstain(input: {
  knowledgeScope: KnowledgeOwnershipScope;
  publicationStatus: PlatformPublicationStatus;
  reviewStatus: PlatformReviewStatus;
  licenseStatus: PlatformLicenseStatus;
  instructionText: string | null;
  validUntil: string | null;
  nowIso: string;
}):
  | { ok: true; instructionText: string; clinicallyUsable: true }
  | Failed {
  if (!isClinicallyUsablePlatformInstruction(input)) {
    return {
      ok: false,
      code: "PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE",
      message:
        "缺合法正文、许可、审查或未发布的平台说明书不得作为临床可用内容返回。",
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
  validUntil: null;
  publicationStatus: "DRAFT";
  reviewStatus: "UNREVIEWED";
} {
  return {
    knowledgeScope: "PLATFORM",
    sourceKind: "PRODUCT_INSTRUCTION",
    versionLabel: null,
    instructionText: null,
    licenseStatus: "MISSING",
    validUntil: null,
    publicationStatus: "DRAFT",
    reviewStatus: "UNREVIEWED",
  };
}
