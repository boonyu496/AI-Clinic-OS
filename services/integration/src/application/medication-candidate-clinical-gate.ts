/**
 * ACI-0488 C2 application orchestration: consume adoptionStore mapping+scope
 * after 0480 CONFIRMED. Generate/apply share the same authoritative gate.
 */

import { evaluateClinicPlatformClinicalSuggestionGate } from "../domain/clinic-platform-clinical-suggestion-gate.js";
import {
  clinicalScopeInstructionStructuredContentSha256,
  type ClinicProductInstructionClinicalScopeRecord,
  type MedicationCandidateClinicalGateProof,
} from "../domain/clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";

export type MedicationCandidateClinicalGateResult =
  | {
      ok: true;
      proof: MedicationCandidateClinicalGateProof;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

function scopeRecordFromPublic(input: {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  status: "CONFIRMED" | "REVOKED";
  revision: number;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION";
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
}): ClinicProductInstructionClinicalScopeRecord {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    status: input.status,
    revision: input.revision,
    catalogKind: input.catalogKind,
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
    mappingRevision: input.mappingRevision,
    instructionStructuredContentSha256:
      input.instructionStructuredContentSha256,
    reviewedBy: input.reviewedBy,
    reviewedAt: input.reviewedAt,
    indicationIcd10Codes: input.indicationIcd10Codes,
    scopePayloadSha256: input.scopePayloadSha256,
    practitionerReference: input.practitionerReference,
    actorId: input.actorId,
    decidedAt: input.decidedAt,
    correlationId: input.correlationId,
  };
}

/**
 * Fresh authoritative gate for one western candidate after 0480 CONFIRMED.
 * Missing store/mapping/scope/adoption → typed deny (never private exemption).
 * Honors mapping.currentlyEffective, scope.effectiveForClinic, and fresh
 * authoritySnapshot; caller instruction cannot override current authority.
 */
export async function evaluateMedicationCandidateClinicalGate(input: {
  adoptionStore: ClinicPlatformSourceAdoptionStore;
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  instruction: StructuredDrugInstruction;
  confirmedDiagnoses: readonly { system: string; code: string }[];
  ageYears?: number;
  pinnedProof?: MedicationCandidateClinicalGateProof;
  now?: Date;
}): Promise<MedicationCandidateClinicalGateResult> {
  const mappingPort = input.adoptionStore.instructionOriginMappings;
  const scopePort = input.adoptionStore.clinicalScopes;
  if (!mappingPort) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
      message: "说明书来源映射持久化尚未配置，不能点选平台候选。",
    };
  }
  if (!scopePort) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_STORE_UNCONFIGURED",
      message: "临床适用范围持久化尚未配置，不能点选平台候选。",
    };
  }

  const now = input.now ?? new Date();
  const mappingResult = await mappingPort.getMapping({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    correlationId: input.correlationId,
    knowledgeReleaseId: input.instruction.releaseId,
    instructionId: input.instruction.id,
    now,
  });
  if (!mappingResult.ok) {
    return {
      ok: false,
      code: mappingResult.code,
      message: mappingResult.message,
    };
  }
  const mapping = mappingResult.mapping;
  if (
    mapping.unbound ||
    mapping.status !== "BOUND" ||
    !mapping.sourceId ||
    !mapping.versionId ||
    !mapping.contentSha256 ||
    !mapping.catalogKind
  ) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED",
      message: "缺少本诊所 BOUND 的说明书平台来源映射，不能点选平台候选。",
    };
  }
  if (mapping.currentlyEffective !== true) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_EFFECTIVE",
      message:
        "说明书来源映射当前未生效（平台条件或映射状态不满足），不能点选。",
    };
  }

  const adoptions = await input.adoptionStore.listAdoptions({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    correlationId: input.correlationId,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    now,
  });
  if (!adoptions.ok) {
    return {
      ok: false,
      code: adoptions.code,
      message: adoptions.message,
    };
  }
  const adoption = adoptions.adoptions.find(
    (item) =>
      item.catalogKind === "PLATFORM_PRODUCT_INSTRUCTION" &&
      item.sourceId === mapping.sourceId &&
      item.versionId === mapping.versionId &&
      item.contentSha256 === mapping.contentSha256,
  );
  const adoptionEffectiveForClinic =
    adoption?.status === "ADOPTED" && adoption.effectiveForClinic === true;
  if (!adoptionEffectiveForClinic) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ADOPTED",
      message: "映射目标平台版本未 ADOPTED 或当前不可用，不能点选。",
    };
  }

  const scopeResult = await scopePort.getScope({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    correlationId: input.correlationId,
    knowledgeReleaseId: input.instruction.releaseId,
    instructionId: input.instruction.id,
    now,
  });
  if (!scopeResult.ok) {
    return {
      ok: false,
      code: scopeResult.code,
      message: scopeResult.message,
    };
  }
  const publicScope = scopeResult.scope;
  const authority = scopeResult.authoritySnapshot;
  if (
    publicScope.unbound ||
    publicScope.status !== "CONFIRMED" ||
    publicScope.effectiveForClinic !== true
  ) {
    return {
      ok: false,
      code: "APPLICABILITY_NOT_ESTABLISHED",
      message:
        "缺少当前有效的医师确认结构化临床适用范围（含来源/审查权威），不能点选。",
    };
  }
  if (
    !authority ||
    authority.reviewStatus !== "APPROVED" ||
    !authority.reviewedBy ||
    !authority.reviewedAt ||
    !authority.instructionStructuredContentSha256 ||
    authority.mappingStatus !== "BOUND" ||
    authority.mappingRevision === null ||
    !authority.catalogKind ||
    !authority.sourceId ||
    !authority.versionId ||
    !authority.contentSha256 ||
    authority.adoptionEffectiveForClinic !== true
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_AUTHORITY_UNESTABLISHED",
      message: "适用范围权威元数据未建立或不完整，不能点选。",
    };
  }
  if (
    authority.knowledgeReleaseId !== publicScope.knowledgeReleaseId ||
    authority.instructionId !== publicScope.instructionId ||
    authority.mappingRevision !== publicScope.mappingRevision ||
    authority.sourceId !== publicScope.sourceId ||
    authority.versionId !== publicScope.versionId ||
    authority.contentSha256 !== publicScope.contentSha256 ||
    authority.instructionStructuredContentSha256 !==
      publicScope.instructionStructuredContentSha256 ||
    authority.reviewedBy !== publicScope.reviewedBy ||
    authority.reviewedAt !== publicScope.reviewedAt
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_AUTHORITY_MISMATCH",
      message: "新鲜权威快照与已确认适用范围绑定不一致，不能点选。",
    };
  }
  // Caller instruction must agree with fresh authority; stale cache cannot override.
  const callerDigest = clinicalScopeInstructionStructuredContentSha256(
    input.instruction,
  );
  if (
    input.instruction.releaseId !== authority.knowledgeReleaseId ||
    input.instruction.id !== authority.instructionId ||
    input.instruction.reviewStatus !== "APPROVED" ||
    callerDigest !== authority.instructionStructuredContentSha256 ||
    input.instruction.reviewedBy !== authority.reviewedBy ||
    input.instruction.reviewedAt !== authority.reviewedAt
  ) {
    return {
      ok: false,
      code: "CLINICAL_SCOPE_INSTRUCTION_STALE",
      message: "调用方说明书快照与当前权威不一致，不能用旧说明书覆盖门禁。",
    };
  }
  if (
    !publicScope.catalogKind ||
    !publicScope.sourceId ||
    !publicScope.versionId ||
    !publicScope.contentSha256 ||
    publicScope.mappingRevision === null ||
    !publicScope.instructionStructuredContentSha256 ||
    !publicScope.reviewedBy ||
    !publicScope.reviewedAt ||
    !publicScope.scopePayloadSha256 ||
    !publicScope.practitionerReference ||
    !publicScope.actorId ||
    !publicScope.decidedAt
  ) {
    return {
      ok: false,
      code: "APPLICABILITY_NOT_ESTABLISHED",
      message: "适用范围绑定字段不完整，不能点选。",
    };
  }

  const scopeRecord = scopeRecordFromPublic({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: publicScope.knowledgeReleaseId,
    instructionId: publicScope.instructionId,
    status: publicScope.status,
    revision: publicScope.revision,
    catalogKind: publicScope.catalogKind,
    sourceId: publicScope.sourceId,
    versionId: publicScope.versionId,
    contentSha256: publicScope.contentSha256,
    mappingRevision: publicScope.mappingRevision,
    instructionStructuredContentSha256:
      publicScope.instructionStructuredContentSha256,
    reviewedBy: publicScope.reviewedBy,
    reviewedAt: publicScope.reviewedAt,
    indicationIcd10Codes: publicScope.indicationIcd10Codes,
    scopePayloadSha256: publicScope.scopePayloadSha256,
    practitionerReference: publicScope.practitionerReference,
    actorId: publicScope.actorId,
    decidedAt: publicScope.decidedAt,
    correlationId: input.correlationId,
  });

  return evaluateClinicPlatformClinicalSuggestionGate({
    mapping: {
      status: mapping.status,
      revision: mapping.revision,
      catalogKind: mapping.catalogKind,
      sourceId: mapping.sourceId,
      versionId: mapping.versionId,
      contentSha256: mapping.contentSha256,
      knowledgeReleaseId: mapping.knowledgeReleaseId,
      instructionId: mapping.instructionId,
    },
    adoptionEffectiveForClinic: true,
    scope: scopeRecord,
    instruction: input.instruction,
    confirmedDiagnoses: input.confirmedDiagnoses,
    ...(input.ageYears !== undefined ? { ageYears: input.ageYears } : {}),
    ...(input.pinnedProof ? { pinnedProof: input.pinnedProof } : {}),
  });
}
