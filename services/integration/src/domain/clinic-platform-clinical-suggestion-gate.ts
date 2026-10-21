/**
 * ACI-0488 C2 pure clinical suggestion gate: origin + adoption + scope + adult applicability.
 * Domain-only; no SQL/HTTP. Does not invent medical bounds.
 */

import type { ClinicInstructionOriginMappingStatus } from "./clinic-instruction-origin-mapping.js";
import {
  clinicalGateProofsEqual,
  clinicalScopeInstructionStructuredContentSha256,
  normalizeScopeIndicationCodes,
  type ClinicProductInstructionClinicalScopeRecord,
  type MedicationCandidateClinicalGateProof,
} from "./clinic-product-instruction-clinical-scope.js";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";
import {
  adultDosageAppliesToPatient,
  matchInstructionIndications,
} from "./medication-candidate-applicability.js";

export type ClinicalSuggestionGateDenial = {
  ok: false;
  code: string;
  message: string;
};

export type ClinicalSuggestionGatePass = {
  ok: true;
  proof: MedicationCandidateClinicalGateProof;
};

export type ClinicalSuggestionGateInput = {
  mapping: {
    status: ClinicInstructionOriginMappingStatus;
    revision: number;
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION";
    sourceId: string;
    versionId: string;
    contentSha256: string;
    knowledgeReleaseId: string;
    instructionId: string;
  } | null;
  adoptionEffectiveForClinic: boolean;
  scope: ClinicProductInstructionClinicalScopeRecord | null;
  instruction: StructuredDrugInstruction;
  confirmedDiagnoses: readonly { system: string; code: string }[];
  ageYears?: number;
  /** When applying, require equality with generation-pinned proof. */
  pinnedProof?: MedicationCandidateClinicalGateProof;
};

export function evaluateClinicPlatformClinicalSuggestionGate(
  input: ClinicalSuggestionGateInput,
): ClinicalSuggestionGatePass | ClinicalSuggestionGateDenial {
  if (!input.mapping || input.mapping.status !== "BOUND") {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ESTABLISHED",
      message: "缺少本诊所 BOUND 的说明书平台来源映射，不能点选平台候选。",
    };
  }
  if (
    !input.mapping.sourceId ||
    !input.mapping.versionId ||
    !input.mapping.contentSha256
  ) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_MAPPING_INCOMPLETE",
      message: "来源映射 tuple 不完整，不能点选平台候选。",
    };
  }
  if (
    input.mapping.knowledgeReleaseId !== input.instruction.releaseId ||
    input.mapping.instructionId !== input.instruction.id
  ) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_INSTRUCTION_MISMATCH",
      message: "来源映射与已审说明书身份不一致。",
    };
  }
  if (!input.adoptionEffectiveForClinic) {
    return {
      ok: false,
      code: "CLINIC_PLATFORM_ORIGIN_NOT_ADOPTED",
      message: "映射目标平台版本未 ADOPTED 或当前不可用，不能点选。",
    };
  }
  if (!input.scope || input.scope.status !== "CONFIRMED") {
    return {
      ok: false,
      code: "APPLICABILITY_NOT_ESTABLISHED",
      message: "缺少医师确认的结构化临床适用范围，不能点选。",
    };
  }
  if (
    input.scope.knowledgeReleaseId !== input.instruction.releaseId ||
    input.scope.instructionId !== input.instruction.id
  ) {
    return {
      ok: false,
      code: "APPLICABILITY_INSTRUCTION_MISMATCH",
      message: "适用范围与已审说明书身份不一致。",
    };
  }
  if (
    input.scope.catalogKind !== input.mapping.catalogKind ||
    input.scope.sourceId !== input.mapping.sourceId ||
    input.scope.versionId !== input.mapping.versionId ||
    input.scope.contentSha256 !== input.mapping.contentSha256 ||
    input.scope.mappingRevision !== input.mapping.revision
  ) {
    return {
      ok: false,
      code: "APPLICABILITY_MAPPING_BINDING_STALE",
      message: "适用范围绑定的映射修订/平台 tuple 已失效，请重新确认。",
    };
  }
  if (input.instruction.reviewStatus !== "APPROVED") {
    return {
      ok: false,
      code: "APPLICABILITY_INSTRUCTION_NOT_APPROVED",
      message: "说明书未 APPROVED，适用范围无效。",
    };
  }
  const liveDigest = clinicalScopeInstructionStructuredContentSha256(
    input.instruction,
  );
  if (
    liveDigest !== input.scope.instructionStructuredContentSha256 ||
    !input.instruction.reviewedBy ||
    !input.instruction.reviewedAt ||
    input.instruction.reviewedBy !== input.scope.reviewedBy ||
    input.instruction.reviewedAt !== input.scope.reviewedAt
  ) {
    return {
      ok: false,
      code: "APPLICABILITY_REVIEW_OR_CONTENT_STALE",
      message: "说明书审查或结构化内容已变化，旧适用范围不能点选。",
    };
  }
  const scopeCodes = normalizeScopeIndicationCodes(
    input.scope.indicationIcd10Codes,
  );
  if (scopeCodes.length === 0) {
    return {
      ok: false,
      code: "INDICATION_CODE_NOT_ESTABLISHED",
      message: "适用范围未包含可核对适应证 ICD。",
    };
  }
  const indication = matchInstructionIndications({
    confirmedDiagnoses: input.confirmedDiagnoses,
    indications: scopeCodes.map((icd10Code) => ({
      text: icd10Code,
      icd10Code,
    })),
  });
  if (indication.outcome === "ABSTAIN") {
    return {
      ok: false,
      code: indication.code,
      message: indication.message,
    };
  }
  const dosage = adultDosageAppliesToPatient({
    ...(input.ageYears !== undefined ? { ageYears: input.ageYears } : {}),
  });
  if (dosage.outcome === "ABSTAIN") {
    return {
      ok: false,
      code: dosage.code,
      message: dosage.message,
    };
  }

  const proof: MedicationCandidateClinicalGateProof = {
    knowledgeReleaseId: input.scope.knowledgeReleaseId,
    instructionId: input.scope.instructionId,
    catalogKind: input.scope.catalogKind,
    sourceId: input.scope.sourceId,
    versionId: input.scope.versionId,
    contentSha256: input.scope.contentSha256,
    mappingRevision: input.scope.mappingRevision,
    scopeRevision: input.scope.revision,
    instructionStructuredContentSha256:
      input.scope.instructionStructuredContentSha256,
    reviewedBy: input.scope.reviewedBy,
    reviewedAt: input.scope.reviewedAt,
    indicationIcd10Codes: scopeCodes,
    scopePayloadSha256: input.scope.scopePayloadSha256,
  };

  if (input.pinnedProof && !clinicalGateProofsEqual(input.pinnedProof, proof)) {
    return {
      ok: false,
      code: "CLINICAL_GATE_PROOF_MISMATCH",
      message:
        "生成时门禁证明与当前权威状态不一致；撤回后再确认不能暗升旧候选。请重新生成。",
    };
  }

  return { ok: true, proof };
}
