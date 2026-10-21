/**
 * ACI-0484 slice B: clinic adoption gate for PLATFORM_PRODUCT_INSTRUCTION.
 * Reuses platform-drug-reference normalize / usability exports; never invents
 * a privileged client or NormalizedPlatformDrugReference fabrication path.
 * currentlyEligible = adoptability under current conditions.
 * ready stays false (catalog boolean semantics); eligible uses catalogState "ready".
 */

import {
  normalizePlatformDrugReference,
  usabilityInputFromPlatformReference,
  type PlatformDrugReference,
} from "./platform-drug-reference.js";
import {
  isClinicallyUsablePlatformInstruction,
  type PlatformKnowledgeSourceKind,
  type PlatformLicenseScope,
  type PlatformLicenseStatus,
  type PlatformPublicationStatus,
  type PlatformReviewStatus,
} from "./platform-knowledge-scope.js";
import { isKnowledgeSha256 } from "./knowledge-provenance.js";
import type { ClinicPlatformSourceAdoptionPlatformGate } from "./clinic-platform-source-adoption.js";

export const PLATFORM_PRODUCT_INSTRUCTION_CATALOG_KIND =
  "PLATFORM_PRODUCT_INSTRUCTION" as const;

export const PRODUCT_INSTRUCTION_VERSION_LIST_LIMIT = 100;

export const clinicPlatformProductInstructionAdoptionCopy = {
  notSigning:
    "产品说明书纳入不是签署、开方或启用候选推荐；患者当次确认仍须单独完成。",
  clinicalSuggestionsDisabled:
    "本切片无论是否 ADOPTED，clinicalSuggestionsEnabled 恒为 false；L3/L4 未激活。",
  platformIneligible:
    "平台产品说明书版本当前不可用、许可不足、哈希不匹配或条件不满足，不得 ADOPT。",
  platformConditionMet: "平台版本条件满足",
  platformConditionUnmet: "平台版本条件不满足",
  catalogTooLarge:
    "产品说明书版本目录范围过大，请按 referenceId 缩小查询；系统不会静默截断。",
} as const;

/** In-transaction snapshot for one canonical instruction version + identity. */
export interface PlatformProductInstructionVersionSnapshot {
  referenceId: string;
  versionId: string;
  contentSha256: string;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  versionLabel: string;
  /** Version-row fields used only for gate; never returned in public metadata. */
  instructionText: string | null;
  sourceKind: string;
  licenseKind: string | null;
  licenseScope: string | null;
  licenseReference: string | null;
  licenseStatus: string;
  validUntil: string | null;
  reviewStatus: string;
  publicationStatus: string;
  sourceUri: string | null;
  sourceLocator: string | null;
  importedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  currentlyEligible: boolean;
  /** Identity-row hash may be NULL; version hash must cover it. */
  identityContentSha256: string | null;
}

export interface PublicPlatformProductInstructionVersion {
  catalogKind: typeof PLATFORM_PRODUCT_INSTRUCTION_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  versionLabel: string;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
}

function productUnavailableGate(
  reason: string,
  abstentionCode: string,
  abstentionMessage: string,
): ClinicPlatformSourceAdoptionPlatformGate {
  return {
    currentlyEligible: false,
    ready: false,
    catalogState: "unavailable",
    abstentionCode,
    abstentionMessage,
    reason,
  };
}

function productIneligibleGate(
  catalogState: ClinicPlatformSourceAdoptionPlatformGate["catalogState"],
  reason: string,
  abstentionCode: string,
  abstentionMessage: string,
): ClinicPlatformSourceAdoptionPlatformGate {
  return {
    currentlyEligible: false,
    ready: false,
    catalogState,
    abstentionCode,
    abstentionMessage,
    reason,
  };
}

/**
 * Build the PlatformDrugReference input for normalize + usability.
 * Version contentSha256 overwrites nullable identity hash.
 */
export function productSnapshotToPlatformReference(
  snapshot: PlatformProductInstructionVersionSnapshot,
): PlatformDrugReference {
  // Cast to concrete unions (not PlatformDrugReference["…"] optionals) so
  // exactOptionalPropertyTypes does not inject undefined into explicit keys.
  // sourceKind/license/publication/review still pass through normalize+usability.
  return {
    referenceId: snapshot.referenceId,
    approvalNumber: snapshot.approvalNumber,
    genericName: snapshot.genericName,
    dosageForm: snapshot.dosageForm,
    strength: snapshot.strength,
    manufacturer: snapshot.manufacturer,
    // Nullable identity hash must not shadow a valid version hash.
    contentSha256: snapshot.contentSha256,
    knowledgeScope: "PLATFORM",
    sourceKind: snapshot.sourceKind as PlatformKnowledgeSourceKind,
    versionLabel: snapshot.versionLabel,
    instructionText: snapshot.instructionText,
    licenseStatus: snapshot.licenseStatus as PlatformLicenseStatus,
    licenseKind: snapshot.licenseKind,
    ...(snapshot.licenseScope === null
      ? { licenseScope: null }
      : {
          licenseScope: snapshot.licenseScope as PlatformLicenseScope,
        }),
    licenseReference: snapshot.licenseReference,
    validUntil: snapshot.validUntil,
    publicationStatus: snapshot.publicationStatus as PlatformPublicationStatus,
    reviewStatus: snapshot.reviewStatus as PlatformReviewStatus,
    sourceUri: snapshot.sourceUri,
    sourceLocator: snapshot.sourceLocator,
    importedBy: snapshot.importedBy,
    reviewedBy: snapshot.reviewedBy,
    reviewedAt: snapshot.reviewedAt,
    currentlyEligible: snapshot.currentlyEligible,
  };
}

/**
 * Evaluate whether the selected product instruction version may be ADOPTed.
 * Does not trust request-side ready/clinicallyUsable flags.
 */
export function evaluateSelectedPlatformProductInstructionForAdoption(input: {
  sourceId: string;
  versionId: string;
  contentSha256: string;
  snapshot: PlatformProductInstructionVersionSnapshot | null;
  now?: Date;
}): ClinicPlatformSourceAdoptionPlatformGate {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  if (!input.snapshot) {
    return productIneligibleGate(
      "not-configured",
      "missing",
      "PLATFORM_SOURCE_ADOPTION_SOURCE_MISSING",
      "平台未登记所选产品说明书版本。",
    );
  }

  const selected = input.snapshot;

  if (selected.referenceId !== input.sourceId) {
    return productIneligibleGate(
      "selected-mismatch",
      "reference-mismatch",
      "PLATFORM_SOURCE_ADOPTION_KIND_MISMATCH",
      "version_id 对应的 reference_id 与请求 sourceId 不一致。",
    );
  }

  if (selected.versionId !== input.versionId) {
    return productIneligibleGate(
      "selected-mismatch",
      "version-mismatch",
      "PLATFORM_SOURCE_ADOPTION_SOURCE_MISSING",
      "平台未登记所选产品说明书版本。",
    );
  }

  if (selected.sourceKind !== "PRODUCT_INSTRUCTION") {
    return productIneligibleGate(
      "selected-mismatch",
      "kind-mismatch",
      "PLATFORM_SOURCE_ADOPTION_KIND_MISMATCH",
      "catalogKind 与平台 sourceKind 不一致。",
    );
  }

  if (
    !isKnowledgeSha256(selected.contentSha256) ||
    selected.contentSha256 !== input.contentSha256
  ) {
    return productIneligibleGate(
      "selected-mismatch",
      "hash-mismatch",
      "PLATFORM_SOURCE_ADOPTION_HASH_MISMATCH",
      "contentSha256 与平台登记原文哈希不一致。",
    );
  }

  if (
    typeof selected.sourceUri === "string" &&
    /unverified|synthetic/i.test(selected.sourceUri)
  ) {
    return productIneligibleGate(
      "insufficient",
      "synthetic",
      "PLATFORM_SOURCE_ADOPTION_SYNTHETIC_DENIED",
      "合成测试来源不得 ADOPT 为诊所临床纳入。",
    );
  }

  if (selected.currentlyEligible === false) {
    return productIneligibleGate(
      "insufficient",
      "invalidated",
      "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
      clinicPlatformProductInstructionAdoptionCopy.platformIneligible,
    );
  }

  const normalized = normalizePlatformDrugReference(
    productSnapshotToPlatformReference(selected),
  );
  const usable = isClinicallyUsablePlatformInstruction(
    usabilityInputFromPlatformReference(normalized, nowIso),
  );

  if (!usable) {
    const reason =
      selected.publicationStatus !== "ACTIVE"
        ? "publication"
        : selected.licenseStatus !== "AUTHORIZED"
          ? "license"
          : selected.validUntil &&
              Date.parse(selected.validUntil) <= now.getTime()
            ? "expired"
            : !selected.instructionText ||
                selected.instructionText.trim().length === 0
              ? "missing-body"
              : "not-ready";
    return productIneligibleGate(
      "insufficient",
      reason,
      "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
      clinicPlatformProductInstructionAdoptionCopy.platformIneligible,
    );
  }

  // Product branch: currentlyEligible is adoptability; ready stays false
  // (catalog boolean semantics). catalogState "ready" is the shared enum only.
  return {
    currentlyEligible: true,
    ready: false,
    catalogState: "ready",
    abstentionCode: null,
    abstentionMessage: null,
    reason: null,
  };
}

export function projectPublicProductInstructionVersion(input: {
  snapshot: PlatformProductInstructionVersionSnapshot;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
}): PublicPlatformProductInstructionVersion {
  return {
    catalogKind: PLATFORM_PRODUCT_INSTRUCTION_CATALOG_KIND,
    sourceId: input.snapshot.referenceId,
    versionId: input.snapshot.versionId,
    contentSha256: input.snapshot.contentSha256,
    approvalNumber: input.snapshot.approvalNumber,
    genericName: input.snapshot.genericName,
    dosageForm: input.snapshot.dosageForm,
    strength: input.snapshot.strength,
    manufacturer: input.snapshot.manufacturer,
    versionLabel: input.snapshot.versionLabel,
    platformGate: input.platformGate,
  };
}

export function productPlatformUnavailableGate(): ClinicPlatformSourceAdoptionPlatformGate {
  return productUnavailableGate(
    "unavailable",
    "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
    "平台产品说明书闸门暂不可用。",
  );
}
