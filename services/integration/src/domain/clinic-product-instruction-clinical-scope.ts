/**
 * ACI-0488 C2: clinic physician-confirmed structured ICD clinical scope.
 * Scope ≠ mapping ≠ adoption ≠ L4 enablement ≠ signing/prescribing.
 * No patient/Encounter facts. AI never invents medical bounds.
 */

import { createHash } from "node:crypto";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import type { CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND } from "./clinic-instruction-origin-mapping.js";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";
import { isKnowledgeSha256 } from "./knowledge-provenance.js";

/** Same canonical fields as medicationInstructionStructuredContentSha256 (no cycle). */
export function clinicalScopeInstructionStructuredContentSha256(
  instruction: StructuredDrugInstruction,
): string {
  return hashCanonicalJson({
    drugCode: instruction.drugCode,
    genericName: instruction.genericName,
    versionLabel: instruction.versionLabel,
    indications: instruction.indications,
    contraindications: instruction.contraindications,
    adultDosage: instruction.adultDosage,
    ...(instruction.pediatricDosage
      ? { pediatricDosage: instruction.pediatricDosage }
      : {}),
  });
}

export const clinicProductInstructionClinicalScopeStatuses = [
  "CONFIRMED",
  "REVOKED",
] as const;

export type ClinicProductInstructionClinicalScopeStatus =
  (typeof clinicProductInstructionClinicalScopeStatuses)[number];

export const clinicProductInstructionClinicalScopeDecisions = [
  "CONFIRM",
  "REVOKE",
] as const;

export type ClinicProductInstructionClinicalScopeDecision =
  (typeof clinicProductInstructionClinicalScopeDecisions)[number];

export const clinicProductInstructionClinicalScopeCopy = {
  notClinicalEnablement:
    "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
  physicianRequired:
    "须由本诊所有效医师明确确认已审支持适应证编码；受控导入不得代签 CONFIRM。",
} as const;

export type ClinicProductInstructionClinicalScopeRecord = {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicProductInstructionClinicalScopeStatus;
  revision: number;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  mappingRevision: number;
  instructionStructuredContentSha256: string;
  reviewedBy: string;
  reviewedAt: string;
  indicationIcd10Codes: readonly string[];
  scopePayloadSha256: string;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
};

export type ClinicProductInstructionClinicalScopeDecisionReceipt = {
  operationId: string;
  decision: ClinicProductInstructionClinicalScopeDecision;
  fromStatus: ClinicProductInstructionClinicalScopeStatus | null;
  toStatus: ClinicProductInstructionClinicalScopeStatus;
  fromRevision: number;
  toRevision: number;
  knowledgeReleaseId: string;
  instructionId: string;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  mappingRevision: number;
  instructionStructuredContentSha256: string;
  reviewedBy: string;
  reviewedAt: string;
  indicationIcd10Codes: readonly string[];
  scopePayloadSha256: string;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
};

export type PublicClinicProductInstructionClinicalScope = {
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicProductInstructionClinicalScopeStatus | null;
  revision: number;
  unbound: boolean;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  mappingRevision: number | null;
  instructionStructuredContentSha256: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  indicationIcd10Codes: readonly string[];
  scopePayloadSha256: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  effectiveForClinic: boolean;
  clinicalSuggestionsEnabled: false;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
  notice: typeof clinicProductInstructionClinicalScopeCopy.notClinicalEnablement;
};

export type ClinicProductInstructionClinicalScopeAuthoritySnapshot = {
  knowledgeReleaseId: string;
  instructionId: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  reviewedBy: string | null;
  reviewedAt: string | null;
  instructionStructuredContentSha256: string;
  supportedIndicationIcd10Codes: readonly string[];
  genericName: string;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  versionLabel: string;
  sourceFileSha256: string | null;
  mappingStatus: "BOUND" | "REVOKED" | null;
  mappingRevision: number | null;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  adoptionEffectiveForClinic: boolean;
};

export type ClinicProductInstructionClinicalScopePolicyFailure = {
  ok: false;
  code: string;
  message: string;
};

export function unboundClinicalScopeProjection(input: {
  knowledgeReleaseId: string;
  instructionId: string;
}): PublicClinicProductInstructionClinicalScope {
  return {
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    status: null,
    revision: 0,
    unbound: true,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    mappingRevision: null,
    instructionStructuredContentSha256: null,
    reviewedBy: null,
    reviewedAt: null,
    indicationIcd10Codes: [],
    scopePayloadSha256: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    effectiveForClinic: false,
    clinicalSuggestionsEnabled: false,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
    notice: clinicProductInstructionClinicalScopeCopy.notClinicalEnablement,
  };
}

export function normalizeScopeIndicationCodes(
  codes: readonly string[],
): string[] {
  const normalized = codes
    .map((code) => code.trim().toUpperCase())
    .filter((code) => code.length > 0);
  return [...new Set(normalized)].sort((a, b) => a.localeCompare(b));
}

export function supportedIndicationCodesFromInstruction(
  instruction: StructuredDrugInstruction,
): string[] {
  return normalizeScopeIndicationCodes(
    instruction.indications
      .map((item) => item.icd10Code)
      .filter((code): code is string => typeof code === "string"),
  );
}

export function buildClinicalScopePayloadForHash(input: {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  mappingRevision: number;
  instructionStructuredContentSha256: string;
  reviewedBy: string;
  reviewedAt: string;
  indicationIcd10Codes: readonly string[];
}): Record<string, unknown> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    catalogKind: input.catalogKind,
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
    mappingRevision: input.mappingRevision,
    instructionStructuredContentSha256:
      input.instructionStructuredContentSha256,
    reviewedBy: input.reviewedBy,
    reviewedAt: input.reviewedAt,
    indicationIcd10Codes: normalizeScopeIndicationCodes(
      input.indicationIcd10Codes,
    ),
  };
}

export function hashClinicProductInstructionClinicalScopePayload(
  payload: unknown,
): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function hashClinicalScopeBindingPayload(
  input: Parameters<typeof buildClinicalScopePayloadForHash>[0],
): string {
  return hashCanonicalJson(buildClinicalScopePayloadForHash(input));
}

export function clinicProductInstructionClinicalScopeOperationPayload(input: {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  decision: ClinicProductInstructionClinicalScopeDecision;
  expectedRevision: number;
  expectedMappingRevision: number | null;
  expectedInstructionStructuredContentSha256: string | null;
  expectedReviewedBy: string | null;
  expectedReviewedAt: string | null;
  indicationIcd10Codes: readonly string[] | null;
}): Record<string, unknown> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    decision: input.decision,
    expectedRevision: input.expectedRevision,
    expectedMappingRevision: input.expectedMappingRevision,
    expectedInstructionStructuredContentSha256:
      input.expectedInstructionStructuredContentSha256,
    expectedReviewedBy: input.expectedReviewedBy,
    expectedReviewedAt: input.expectedReviewedAt,
    indicationIcd10Codes: input.indicationIcd10Codes
      ? normalizeScopeIndicationCodes(input.indicationIcd10Codes)
      : null,
  };
}

export function validateClinicalScopeDecisionInput(input: {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: string;
  expectedRevision: number;
  expectedMappingRevision?: number;
  expectedInstructionStructuredContentSha256?: string;
  expectedReviewedBy?: string;
  expectedReviewedAt?: string;
  indicationIcd10Codes?: readonly string[];
}):
  | {
      ok: true;
      knowledgeReleaseId: string;
      instructionId: string;
      decision: ClinicProductInstructionClinicalScopeDecision;
      expectedRevision: number;
      expectedMappingRevision: number | null;
      expectedInstructionStructuredContentSha256: string | null;
      expectedReviewedBy: string | null;
      expectedReviewedAt: string | null;
      indicationIcd10Codes: readonly string[] | null;
    }
  | ClinicProductInstructionClinicalScopePolicyFailure {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(input.knowledgeReleaseId)) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "knowledgeReleaseId 必须为有效 UUID。",
    };
  }
  if (!uuid.test(input.instructionId)) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "instructionId 必须为有效 UUID。",
    };
  }
  if (input.decision !== "CONFIRM" && input.decision !== "REVOKE") {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "decision 仅允许 CONFIRM 或 REVOKE。",
    };
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "expectedRevision 必须为非负整数。",
    };
  }
  if (input.decision === "REVOKE") {
    return {
      ok: true,
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      decision: "REVOKE",
      expectedRevision: input.expectedRevision,
      expectedMappingRevision: null,
      expectedInstructionStructuredContentSha256: null,
      expectedReviewedBy: null,
      expectedReviewedAt: null,
      indicationIcd10Codes: null,
    };
  }
  if (
    input.expectedMappingRevision === undefined ||
    !Number.isInteger(input.expectedMappingRevision) ||
    input.expectedMappingRevision < 1
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "CONFIRM 须提供正整数 expectedMappingRevision。",
    };
  }
  if (
    !input.expectedInstructionStructuredContentSha256 ||
    !isKnowledgeSha256(input.expectedInstructionStructuredContentSha256)
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message:
        "CONFIRM 须提供有效 expectedInstructionStructuredContentSha256。",
    };
  }
  const reviewedBy = input.expectedReviewedBy?.trim() ?? "";
  const reviewedAt = input.expectedReviewedAt?.trim() ?? "";
  if (!reviewedBy || !reviewedAt) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "CONFIRM 须提供非空 expectedReviewedBy/At。",
    };
  }
  const codes = normalizeScopeIndicationCodes(input.indicationIcd10Codes ?? []);
  if (codes.length === 0) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "CONFIRM 须选择非空已审支持适应证 ICD 编码。",
    };
  }
  return {
    ok: true,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    decision: "CONFIRM",
    expectedRevision: input.expectedRevision,
    expectedMappingRevision: input.expectedMappingRevision,
    expectedInstructionStructuredContentSha256:
      input.expectedInstructionStructuredContentSha256,
    expectedReviewedBy: reviewedBy,
    expectedReviewedAt: reviewedAt,
    indicationIcd10Codes: codes,
  };
}

export function assertSelectedCodesSupportedByInstruction(input: {
  instruction: StructuredDrugInstruction;
  indicationIcd10Codes: readonly string[];
}): true | ClinicProductInstructionClinicalScopePolicyFailure {
  const supported = new Set(
    supportedIndicationCodesFromInstruction(input.instruction),
  );
  if (supported.size === 0) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_INDICATION_CODE_NOT_ESTABLISHED",
      message: "已审核说明书未提供可核对的适应证 ICD 编码，不能确认适用范围。",
    };
  }
  const selected = normalizeScopeIndicationCodes(input.indicationIcd10Codes);
  if (selected.length === 0) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_INDICATION_CODE_NOT_ESTABLISHED",
      message: "未选择适应证 ICD 编码，不能确认适用范围。",
    };
  }
  for (const code of selected) {
    if (!supported.has(code)) {
      return {
        ok: false,
        code: "CLINICAL_SCOPE_INDICATION_NOT_SUPPORTED",
        message: "所选 ICD 不在该说明书已审适应证编码内。",
      };
    }
  }
  return true;
}

export function assertInstructionReviewSnapshotMatches(input: {
  instruction: StructuredDrugInstruction;
  expectedInstructionStructuredContentSha256: string;
  expectedReviewedBy: string;
  expectedReviewedAt: string;
}): true | ClinicProductInstructionClinicalScopePolicyFailure {
  if (input.instruction.reviewStatus !== "APPROVED") {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_INSTRUCTION_NOT_APPROVED",
      message: "说明书未 APPROVED，不能确认适用范围。",
    };
  }
  const liveDigest = clinicalScopeInstructionStructuredContentSha256(
    input.instruction,
  );
  if (liveDigest !== input.expectedInstructionStructuredContentSha256) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_STRUCTURED_CONTENT_STALE",
      message: "说明书结构化内容已变化，请重新加载后再确认适用范围。",
    };
  }
  if (
    !input.instruction.reviewedBy ||
    !input.instruction.reviewedAt ||
    input.instruction.reviewedBy !== input.expectedReviewedBy ||
    input.instruction.reviewedAt !== input.expectedReviewedAt
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_REVIEW_SNAPSHOT_STALE",
      message: "说明书审查快照已变化，请重新加载后再确认适用范围。",
    };
  }
  return true;
}

export function projectPublicClinicalScope(input: {
  record: ClinicProductInstructionClinicalScopeRecord | null;
  knowledgeReleaseId: string;
  instructionId: string;
  bindingStillEffective: boolean;
}): PublicClinicProductInstructionClinicalScope {
  if (!input.record) {
    return unboundClinicalScopeProjection({
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
    });
  }
  const effectiveForClinic =
    input.record.status === "CONFIRMED" && input.bindingStillEffective;
  return {
    knowledgeReleaseId: input.record.knowledgeReleaseId,
    instructionId: input.record.instructionId,
    status: input.record.status,
    revision: input.record.revision,
    unbound: false,
    catalogKind: input.record.catalogKind,
    sourceId: input.record.sourceId,
    versionId: input.record.versionId,
    contentSha256: input.record.contentSha256,
    mappingRevision: input.record.mappingRevision,
    instructionStructuredContentSha256:
      input.record.instructionStructuredContentSha256,
    reviewedBy: input.record.reviewedBy,
    reviewedAt: input.record.reviewedAt,
    indicationIcd10Codes: input.record.indicationIcd10Codes,
    scopePayloadSha256: input.record.scopePayloadSha256,
    practitionerReference: input.record.practitionerReference,
    actorId: input.record.actorId,
    decidedAt: input.record.decidedAt,
    effectiveForClinic,
    clinicalSuggestionsEnabled: false,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
    notice: clinicProductInstructionClinicalScopeCopy.notClinicalEnablement,
  };
}

export function applyClinicalScopeDecision(input: {
  current: ClinicProductInstructionClinicalScopeRecord | null;
  decision: ClinicProductInstructionClinicalScopeDecision;
  expectedRevision: number;
  binding: {
    catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
    sourceId: string;
    versionId: string;
    contentSha256: string;
    mappingRevision: number;
    instructionStructuredContentSha256: string;
    reviewedBy: string;
    reviewedAt: string;
    indicationIcd10Codes: readonly string[];
  } | null;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  tenantId: string;
  clinicId: string;
}):
  | {
      ok: true;
      next: ClinicProductInstructionClinicalScopeRecord;
      receipt: Omit<
        ClinicProductInstructionClinicalScopeDecisionReceipt,
        "operationId"
      >;
    }
  | ClinicProductInstructionClinicalScopePolicyFailure {
  const currentRevision = input.current?.revision ?? 0;
  if (currentRevision !== input.expectedRevision) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_CAS_CONFLICT",
      message: "expectedRevision 与当前适用范围修订不一致，请重新加载。",
    };
  }

  if (input.decision === "REVOKE") {
    if (!input.current || input.current.status !== "CONFIRMED") {
      return {
        ok: false,
        code: "CLINICAL_SCOPE_TRANSITION_CONFLICT",
        message: "仅已 CONFIRMED 的适用范围可 REVOKE。",
      };
    }
    const next: ClinicProductInstructionClinicalScopeRecord = {
      ...input.current,
      status: "REVOKED",
      revision: currentRevision + 1,
      practitionerReference: input.practitionerReference,
      actorId: input.actorId,
      decidedAt: input.decidedAt,
      correlationId: input.correlationId,
    };
    return {
      ok: true,
      next,
      receipt: {
        decision: "REVOKE",
        fromStatus: input.current.status,
        toStatus: "REVOKED",
        fromRevision: currentRevision,
        toRevision: next.revision,
        knowledgeReleaseId: next.knowledgeReleaseId,
        instructionId: next.instructionId,
        catalogKind: next.catalogKind,
        sourceId: next.sourceId,
        versionId: next.versionId,
        contentSha256: next.contentSha256,
        mappingRevision: next.mappingRevision,
        instructionStructuredContentSha256:
          next.instructionStructuredContentSha256,
        reviewedBy: next.reviewedBy,
        reviewedAt: next.reviewedAt,
        indicationIcd10Codes: next.indicationIcd10Codes,
        scopePayloadSha256: next.scopePayloadSha256,
        practitionerReference: next.practitionerReference,
        actorId: next.actorId,
        decidedAt: next.decidedAt,
        correlationId: next.correlationId,
      },
    };
  }

  if (!input.binding) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_VALIDATION_ERROR",
      message: "CONFIRM 缺少权威绑定快照。",
    };
  }

  const scopePayloadSha256 = hashClinicalScopeBindingPayload({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    catalogKind: input.binding.catalogKind,
    sourceId: input.binding.sourceId,
    versionId: input.binding.versionId,
    contentSha256: input.binding.contentSha256,
    mappingRevision: input.binding.mappingRevision,
    instructionStructuredContentSha256:
      input.binding.instructionStructuredContentSha256,
    reviewedBy: input.binding.reviewedBy,
    reviewedAt: input.binding.reviewedAt,
    indicationIcd10Codes: input.binding.indicationIcd10Codes,
  });

  const next: ClinicProductInstructionClinicalScopeRecord = {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    status: "CONFIRMED",
    revision: currentRevision + 1,
    catalogKind: input.binding.catalogKind,
    sourceId: input.binding.sourceId,
    versionId: input.binding.versionId,
    contentSha256: input.binding.contentSha256,
    mappingRevision: input.binding.mappingRevision,
    instructionStructuredContentSha256:
      input.binding.instructionStructuredContentSha256,
    reviewedBy: input.binding.reviewedBy,
    reviewedAt: input.binding.reviewedAt,
    indicationIcd10Codes: normalizeScopeIndicationCodes(
      input.binding.indicationIcd10Codes,
    ),
    scopePayloadSha256,
    practitionerReference: input.practitionerReference,
    actorId: input.actorId,
    decidedAt: input.decidedAt,
    correlationId: input.correlationId,
  };
  return {
    ok: true,
    next,
    receipt: {
      decision: "CONFIRM",
      fromStatus: input.current?.status ?? null,
      toStatus: "CONFIRMED",
      fromRevision: currentRevision,
      toRevision: next.revision,
      knowledgeReleaseId: next.knowledgeReleaseId,
      instructionId: next.instructionId,
      catalogKind: next.catalogKind,
      sourceId: next.sourceId,
      versionId: next.versionId,
      contentSha256: next.contentSha256,
      mappingRevision: next.mappingRevision,
      instructionStructuredContentSha256:
        next.instructionStructuredContentSha256,
      reviewedBy: next.reviewedBy,
      reviewedAt: next.reviewedAt,
      indicationIcd10Codes: next.indicationIcd10Codes,
      scopePayloadSha256: next.scopePayloadSha256,
      practitionerReference: next.practitionerReference,
      actorId: next.actorId,
      decidedAt: next.decidedAt,
      correlationId: next.correlationId,
    },
  };
}

/** Non-patient proof pinned on L4 generation for apply TOCTOU equality. */
export type MedicationCandidateClinicalGateProof = {
  knowledgeReleaseId: string;
  instructionId: string;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  mappingRevision: number;
  scopeRevision: number;
  instructionStructuredContentSha256: string;
  reviewedBy: string;
  reviewedAt: string;
  indicationIcd10Codes: readonly string[];
  scopePayloadSha256: string;
};

export function clinicalGateProofsEqual(
  left: MedicationCandidateClinicalGateProof,
  right: MedicationCandidateClinicalGateProof,
): boolean {
  return hashCanonicalJson(left) === hashCanonicalJson(right);
}
