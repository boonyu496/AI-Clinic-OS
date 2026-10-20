/**
 * 平台药品参考与诊所调用。
 *
 * 通用说明书版本归 PLATFORM；诊所私有补充归 CLINIC 且不回写。
 * 患者病历、处方和库存不进入这份参考。无合法正文保持草稿，不伪造发布。
 */

import {
  clinicalPlatformInstructionOrAbstain,
  defaultDraftPlatformMetadata,
  isClinicallyUsablePlatformInstruction,
  rejectClinicPlatformPublish,
  rejectClinicSupplementWriteback,
  type KnowledgeOwnershipScope,
  type PlatformKnowledgeSourceKind,
  type PlatformLicenseScope,
  type PlatformLicenseStatus,
  type PlatformPublicationStatus,
  type PlatformReviewStatus,
} from "./platform-knowledge-scope.js";

const patientFields = [
  "patientId",
  "prescriptionId",
  "stockQuantity",
  "warehouseId",
] as const;

export interface PlatformDrugReference {
  referenceId: string;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  contentSha256: string | null;
  /** 缺省由 normalize 补为 PLATFORM 草稿；catalog 身份行可不带正文。 */
  knowledgeScope?: KnowledgeOwnershipScope;
  sourceKind?: PlatformKnowledgeSourceKind;
  versionLabel?: string | null;
  instructionText?: string | null;
  licenseStatus?: PlatformLicenseStatus;
  licenseKind?: string | null;
  licenseScope?: PlatformLicenseScope | null;
  licenseReference?: string | null;
  validUntil?: string | null;
  publicationStatus?: PlatformPublicationStatus;
  reviewStatus?: PlatformReviewStatus;
  sourceUri?: string | null;
  sourceLocator?: string | null;
  importedBy?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  /** 0084 当前有效性；由仓储按事件重算。 */
  currentlyEligible?: boolean;
}

export interface PlatformDrugReferenceRead {
  referenceId: string;
  tenantId: string;
  clinicId: string;
  practitionerId: string;
  practitionerReference: string;
  encounterId: string;
  readAt: string;
  versionLabel: string | null;
  versionId: string | null;
  pinnedContentSha256: string | null;
  clinicallyUsable: boolean;
}

export interface ClinicDrugRegimenOverlay {
  overlayId: string;
  platformReferenceId: string;
  tenantId: string;
  clinicId: string;
  indication: string;
  dose: string;
  route: string;
  platformVersionLabel: string | null;
}

export type PlatformDrugReferenceCode =
  | "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN"
  | "PLATFORM_REFERENCE_READ_CONTEXT_REQUIRED"
  | "CLINIC_OVERLAY_SCOPE_MISMATCH"
  | "CLINIC_OVERLAY_INCOMPLETE"
  | "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC"
  | "CLINIC_SUPPLEMENT_WRITEBACK_FORBIDDEN"
  | "PLATFORM_INSTRUCTION_NOT_CLINICALLY_USABLE";

type Failed = { ok: false; code: PlatformDrugReferenceCode; message: string };

function requiredText(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export type NormalizedPlatformDrugReference = PlatformDrugReference & {
  knowledgeScope: KnowledgeOwnershipScope;
  sourceKind: PlatformKnowledgeSourceKind;
  versionLabel: string | null;
  instructionText: string | null;
  licenseStatus: PlatformLicenseStatus;
  licenseKind: string | null;
  licenseScope: PlatformLicenseScope;
  licenseReference: string | null;
  validUntil: string | null;
  publicationStatus: PlatformPublicationStatus;
  reviewStatus: PlatformReviewStatus;
  sourceUri: string | null;
  sourceLocator: string | null;
  importedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  currentlyEligible: boolean;
};

/** 将仅身份行补齐为草稿元数据；不编造说明书正文或发布状态。 */
export function normalizePlatformDrugReference(
  partial: PlatformDrugReference,
): NormalizedPlatformDrugReference {
  const draft = defaultDraftPlatformMetadata();
  return {
    referenceId: partial.referenceId,
    approvalNumber: partial.approvalNumber,
    genericName: partial.genericName,
    dosageForm: partial.dosageForm,
    strength: partial.strength,
    manufacturer: partial.manufacturer,
    contentSha256: partial.contentSha256,
    knowledgeScope: partial.knowledgeScope ?? draft.knowledgeScope,
    sourceKind: partial.sourceKind ?? draft.sourceKind,
    versionLabel:
      partial.versionLabel === undefined
        ? draft.versionLabel
        : partial.versionLabel,
    instructionText:
      partial.instructionText === undefined
        ? draft.instructionText
        : partial.instructionText,
    licenseStatus: partial.licenseStatus ?? draft.licenseStatus,
    licenseKind:
      partial.licenseKind === undefined ? draft.licenseKind : partial.licenseKind,
    licenseScope: partial.licenseScope ?? draft.licenseScope,
    licenseReference:
      partial.licenseReference === undefined
        ? draft.licenseReference
        : partial.licenseReference,
    validUntil:
      partial.validUntil === undefined ? draft.validUntil : partial.validUntil,
    publicationStatus: partial.publicationStatus ?? draft.publicationStatus,
    reviewStatus: partial.reviewStatus ?? draft.reviewStatus,
    sourceUri:
      partial.sourceUri === undefined ? draft.sourceUri : partial.sourceUri,
    sourceLocator:
      partial.sourceLocator === undefined
        ? draft.sourceLocator
        : partial.sourceLocator,
    importedBy:
      partial.importedBy === undefined ? draft.importedBy : partial.importedBy,
    reviewedBy:
      partial.reviewedBy === undefined ? draft.reviewedBy : partial.reviewedBy,
    reviewedAt:
      partial.reviewedAt === undefined ? draft.reviewedAt : partial.reviewedAt,
    currentlyEligible: partial.currentlyEligible !== false,
  };
}

export function usabilityInputFromPlatformReference(
  reference: NormalizedPlatformDrugReference,
  nowIso: string,
) {
  return {
    knowledgeScope: reference.knowledgeScope,
    sourceKind: reference.sourceKind,
    publicationStatus: reference.publicationStatus,
    reviewStatus: reference.reviewStatus,
    licenseStatus: reference.licenseStatus,
    licenseKind: reference.licenseKind,
    licenseScope: reference.licenseScope,
    licenseReference: reference.licenseReference,
    instructionText: reference.instructionText,
    validUntil: reference.validUntil,
    versionLabel: reference.versionLabel,
    contentSha256: reference.contentSha256,
    sourceUri: reference.sourceUri,
    sourceLocator: reference.sourceLocator,
    importedBy: reference.importedBy,
    reviewedBy: reference.reviewedBy,
    reviewedAt: reference.reviewedAt,
    approvalNumber: reference.approvalNumber,
    genericName: reference.genericName,
    dosageForm: reference.dosageForm,
    strength: reference.strength,
    manufacturer: reference.manufacturer,
    currentlyEligible: reference.currentlyEligible,
    nowIso,
  };
}

export function platformReferenceContainsPatientData(
  record: object,
): boolean {
  const row = record as Record<string, unknown>;
  return patientFields.some((field) => {
    const value = row[field];
    return typeof value === "string" ? value.trim().length > 0 : value != null;
  });
}

export function readPlatformDrugReference(input: {
  reference: PlatformDrugReference;
  tenantId: string;
  clinicId: string;
  practitionerId: string;
  practitionerReference: string;
  encounterId: string;
  readAt: string;
  versionId?: string | null;
  pinnedContentSha256?: string | null;
}):
  | { ok: true; reference: PlatformDrugReference; read: PlatformDrugReferenceRead }
  | Failed {
  if (platformReferenceContainsPatientData(input.reference)) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN",
      message: "平台药品参考不得保存患者、处方或库存。",
    };
  }
  const reference = normalizePlatformDrugReference(input.reference);
  if (
    !requiredText(input.tenantId) ||
    !requiredText(input.clinicId) ||
    !requiredText(input.practitionerId) ||
    !requiredText(input.practitionerReference) ||
    !requiredText(input.encounterId) ||
    !requiredText(input.readAt)
  ) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_READ_CONTEXT_REQUIRED",
      message: "调用平台药品参考必须记下诊所、医师和就诊。",
    };
  }
  const clinicallyUsable = isClinicallyUsablePlatformInstruction(
    usabilityInputFromPlatformReference(reference, input.readAt),
  );
  return {
    ok: true,
    reference,
    read: {
      referenceId: reference.referenceId,
      tenantId: input.tenantId.trim(),
      clinicId: input.clinicId.trim(),
      practitionerId: input.practitionerId.trim(),
      practitionerReference: input.practitionerReference.trim(),
      encounterId: input.encounterId.trim(),
      readAt: input.readAt.trim(),
      versionLabel: reference.versionLabel,
      versionId: input.versionId ?? null,
      pinnedContentSha256: input.pinnedContentSha256 ?? reference.contentSha256,
      clinicallyUsable,
    },
  };
}

export function createClinicDrugRegimenOverlay(input: {
  overlayId: string;
  reference: PlatformDrugReference;
  tenantId: string;
  clinicId: string;
  indication: string;
  dose: string;
  route: string;
}):
  | {
      ok: true;
      reference: PlatformDrugReference;
      overlay: ClinicDrugRegimenOverlay;
    }
  | Failed {
  if (platformReferenceContainsPatientData(input.reference)) {
    return {
      ok: false,
      code: "PLATFORM_REFERENCE_PATIENT_DATA_FORBIDDEN",
      message: "平台药品参考不得保存患者、处方或库存。",
    };
  }
  const reference = normalizePlatformDrugReference(input.reference);
  if (
    !requiredText(input.overlayId) ||
    !requiredText(input.tenantId) ||
    !requiredText(input.clinicId) ||
    !requiredText(input.indication) ||
    !requiredText(input.dose) ||
    !requiredText(input.route)
  ) {
    return {
      ok: false,
      code: "CLINIC_OVERLAY_INCOMPLETE",
      message: "诊所用法必须写明本诊所、适应证、剂量和途径。",
    };
  }
  return {
    ok: true,
    reference,
    overlay: {
      overlayId: input.overlayId.trim(),
      platformReferenceId: reference.referenceId,
      tenantId: input.tenantId.trim(),
      clinicId: input.clinicId.trim(),
      indication: input.indication.trim(),
      dose: input.dose.trim(),
      route: input.route.trim(),
      platformVersionLabel: reference.versionLabel ?? null,
    },
  };
}

export function readClinicDrugRegimenOverlay(input: {
  overlay: ClinicDrugRegimenOverlay;
  tenantId: string;
  clinicId: string;
}): { ok: true; overlay: ClinicDrugRegimenOverlay } | Failed {
  if (
    input.overlay.tenantId !== input.tenantId.trim() ||
    input.overlay.clinicId !== input.clinicId.trim()
  ) {
    return {
      ok: false,
      code: "CLINIC_OVERLAY_SCOPE_MISMATCH",
      message: "诊所自己的用法只供这家诊所读取。",
    };
  }
  return { ok: true, overlay: input.overlay };
}

export function publishPlatformDrugReferenceByClinic(_input: {
  reference: PlatformDrugReference;
}): Failed {
  return rejectClinicPlatformPublish();
}

export function applyClinicOverlayToPlatformReference(_input: {
  reference: PlatformDrugReference;
  overlay: ClinicDrugRegimenOverlay;
}): Failed {
  return rejectClinicSupplementWriteback();
}

export function clinicalInstructionFromPlatformReference(input: {
  reference: PlatformDrugReference;
  nowIso: string;
}):
  | { ok: true; instructionText: string; clinicallyUsable: true }
  | Failed {
  const reference = normalizePlatformDrugReference(input.reference);
  const result = clinicalPlatformInstructionOrAbstain(
    usabilityInputFromPlatformReference(reference, input.nowIso),
  );
  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      message: result.message,
    };
  }
  return result;
}

/**
 * 普通 API 投影：无许可/草稿/过期正文不得出现在任何嵌套字段。
 * 可临床用时才带 instructionText / clinicalInstructionText。
 */
export function publicPlatformDrugReferenceProjection(
  reference: PlatformDrugReference,
  nowIso: string,
): Record<string, unknown> {
  const normalized = normalizePlatformDrugReference(reference);
  const clinical = clinicalInstructionFromPlatformReference({
    reference: normalized,
    nowIso,
  });
  const base: Record<string, unknown> = {
    referenceId: normalized.referenceId,
    approvalNumber: normalized.approvalNumber,
    genericName: normalized.genericName,
    dosageForm: normalized.dosageForm,
    strength: normalized.strength,
    manufacturer: normalized.manufacturer,
    contentSha256: normalized.contentSha256,
    knowledgeScope: normalized.knowledgeScope,
    sourceKind: normalized.sourceKind,
    versionLabel: normalized.versionLabel,
    licenseStatus: normalized.licenseStatus,
    licenseKind: normalized.licenseKind,
    licenseScope: normalized.licenseScope,
    validUntil: normalized.validUntil,
    publicationStatus: normalized.publicationStatus,
    reviewStatus: normalized.reviewStatus,
    clinicallyUsable: clinical.ok,
    clinicalInstructionText: clinical.ok ? clinical.instructionText : null,
  };
  if (clinical.ok) {
    base.instructionText = clinical.instructionText;
  }
  return base;
}

export function platformCallOperationPayload(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  referenceId: string;
  practitionerId: string;
  practitionerReference: string;
  encounterId: string;
}): Record<string, string> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    referenceId: input.referenceId,
    practitionerId: input.practitionerId,
    practitionerReference: input.practitionerReference,
    encounterId: input.encounterId,
  };
}

export function platformOverlayWriteOperationPayload(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  referenceId: string;
  indication: string;
  dose: string;
  route: string;
}): Record<string, string> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    referenceId: input.referenceId,
    indication: input.indication,
    dose: input.dose,
    route: input.route,
  };
}
