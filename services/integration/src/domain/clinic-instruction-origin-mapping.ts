/**
 * ACI-0486 C1: authoritative PLATFORM_PRODUCT_INSTRUCTION origin mapping
 * for a clinic knowledge instruction identity. Mapping ≠ adoption, ≠
 * applicability, ≠ L4 enablement, ≠ signing/prescribing.
 */

import { createHash } from "node:crypto";
import type { StructuredDrugInstruction } from "./knowledge-drug-instruction.js";
import {
  canUseDrugInstructionSource,
  drugInstructionMatchesSource,
  hasIndependentDrugInstructionReview,
  hasValidKnowledgeReleaseSource,
  isKnowledgeSha256,
  type KnowledgeReleaseSource,
} from "./knowledge-provenance.js";
import type { PlatformProductInstructionVersionSnapshot } from "./clinic-platform-product-instruction-adoption.js";
import { evaluateSelectedPlatformProductInstructionForAdoption } from "./clinic-platform-product-instruction-adoption.js";
import type { ClinicPlatformSourceAdoptionPlatformGate } from "./clinic-platform-source-adoption.js";

export const CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND =
  "PLATFORM_PRODUCT_INSTRUCTION" as const;

export const clinicInstructionOriginMappingStatuses = [
  "BOUND",
  "REVOKED",
] as const;

export type ClinicInstructionOriginMappingStatus =
  (typeof clinicInstructionOriginMappingStatuses)[number];

export const clinicInstructionOriginMappingDecisions = [
  "CONFIRM",
  "REVOKE",
] as const;

export type ClinicInstructionOriginMappingDecision =
  (typeof clinicInstructionOriginMappingDecisions)[number];

export const clinicInstructionOriginMappingCopy = {
  notClinicalEnablement:
    "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
  physicianRequired:
    "须由本诊所有效医师明确确认映射身份；受控导入不得代签 CONFIRM。",
  hashMustAgree:
    "诊所说明书原件 hash、release 出处原件 hash 与平台版本 raw hash 必须逐字节一致。",
} as const;

export type ClinicInstructionOriginMappingRecord = {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicInstructionOriginMappingStatus;
  revision: number;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
};

export type ClinicInstructionOriginMappingDecisionReceipt = {
  operationId: string;
  decision: ClinicInstructionOriginMappingDecision;
  fromStatus: ClinicInstructionOriginMappingStatus | null;
  toStatus: ClinicInstructionOriginMappingStatus;
  fromRevision: number;
  toRevision: number;
  knowledgeReleaseId: string;
  instructionId: string;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
};

export type PublicClinicInstructionOriginMapping = {
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicInstructionOriginMappingStatus | null;
  revision: number;
  unbound: boolean;
  catalogKind: typeof CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  currentlyEffective: boolean;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate | null;
  clinicalSuggestionsEnabled: false;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
  notice: typeof clinicInstructionOriginMappingCopy.notClinicalEnablement;
};

export type ClinicInstructionOriginMappingPolicyFailure = {
  ok: false;
  code: string;
  message: string;
};

export function unboundMappingProjection(input: {
  knowledgeReleaseId: string;
  instructionId: string;
}): PublicClinicInstructionOriginMapping {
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
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    currentlyEffective: false,
    platformGate: null,
    clinicalSuggestionsEnabled: false,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
    notice: clinicInstructionOriginMappingCopy.notClinicalEnablement,
  };
}

export function projectPublicInstructionOriginMapping(input: {
  record: ClinicInstructionOriginMappingRecord | null;
  knowledgeReleaseId: string;
  instructionId: string;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate | null;
}): PublicClinicInstructionOriginMapping {
  if (!input.record) {
    return unboundMappingProjection({
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
    });
  }
  const currentlyEffective =
    input.record.status === "BOUND" &&
    input.platformGate?.currentlyEligible === true;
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
    practitionerReference: input.record.practitionerReference,
    actorId: input.record.actorId,
    decidedAt: input.record.decidedAt,
    currentlyEffective,
    platformGate: input.platformGate,
    clinicalSuggestionsEnabled: false,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
    notice: clinicInstructionOriginMappingCopy.notClinicalEnablement,
  };
}

export function validateInstructionOriginMappingDecisionInput(input: {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: string;
  expectedRevision: number;
  sourceId?: string;
  versionId?: string;
  contentSha256?: string;
}):
  | {
      ok: true;
      knowledgeReleaseId: string;
      instructionId: string;
      decision: ClinicInstructionOriginMappingDecision;
      expectedRevision: number;
      sourceId: string | null;
      versionId: string | null;
      contentSha256: string | null;
    }
  | ClinicInstructionOriginMappingPolicyFailure {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(input.knowledgeReleaseId)) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
      message: "knowledgeReleaseId 必须为有效 UUID。",
    };
  }
  if (!uuid.test(input.instructionId)) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
      message: "instructionId 必须为有效 UUID。",
    };
  }
  if (
    !(clinicInstructionOriginMappingDecisions as readonly string[]).includes(
      input.decision,
    )
  ) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
      message: "decision 仅允许 CONFIRM 或 REVOKE。",
    };
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
      message: "expectedRevision 须为非负整数。",
    };
  }
  const decision = input.decision as ClinicInstructionOriginMappingDecision;
  if (decision === "CONFIRM") {
    if (
      typeof input.sourceId !== "string" ||
      !input.sourceId.trim() ||
      typeof input.versionId !== "string" ||
      !input.versionId.trim() ||
      typeof input.contentSha256 !== "string" ||
      !isKnowledgeSha256(input.contentSha256)
    ) {
      return {
        ok: false,
        code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
        message:
          "CONFIRM 必须提供精确 sourceId、versionId 与 64 位 contentSha256。",
      };
    }
    return {
      ok: true,
      knowledgeReleaseId: input.knowledgeReleaseId,
      instructionId: input.instructionId,
      decision,
      expectedRevision: input.expectedRevision,
      sourceId: input.sourceId.trim(),
      versionId: input.versionId.trim(),
      contentSha256: input.contentSha256,
    };
  }
  return {
    ok: true,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    decision,
    expectedRevision: input.expectedRevision,
    sourceId: null,
    versionId: null,
    contentSha256: null,
  };
}

export function clinicInstructionOriginMappingOperationPayload(input: {
  tenantId: string;
  clinicId: string;
  knowledgeReleaseId: string;
  instructionId: string;
  decision: ClinicInstructionOriginMappingDecision;
  expectedRevision: number;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
}): Record<string, unknown> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    decision: input.decision,
    expectedRevision: input.expectedRevision,
    catalogKind: CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND,
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
  };
}

export function hashClinicInstructionOriginMappingPayload(
  payload: unknown,
): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function assertClinicInstructionEligibleForPlatformMapping(input: {
  release: KnowledgeReleaseSource & {
    status: string;
    reviewStatus: string;
    tenantId: string;
    clinicId: string;
    id: string;
  };
  instruction: StructuredDrugInstruction;
  drugs: readonly {
    id: string;
    nedlCode: string | null;
    genericName: string;
    approvalNumber: string | null;
    dosageForm: string | null;
    strength: string | null;
    manufacturer: string | null;
  }[];
  tenantId: string;
  clinicId: string;
  now: Date;
}): true | ClinicInstructionOriginMappingPolicyFailure {
  if (
    input.release.tenantId !== input.tenantId ||
    input.release.clinicId !== input.clinicId ||
    input.instruction.tenantId !== input.tenantId ||
    input.instruction.clinicId !== input.clinicId ||
    input.instruction.releaseId !== input.release.id
  ) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_SCOPE_MISMATCH",
      message: "说明书与 release 不在当前租户诊所作用域。",
    };
  }
  if (input.release.status !== "ACTIVE") {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_RELEASE_NOT_ACTIVE",
      message: "知识 release 非 ACTIVE，不能 CONFIRM 映射。",
    };
  }
  if (input.release.reviewStatus !== "APPROVED") {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_RELEASE_NOT_APPROVED",
      message: "知识 release 未 APPROVED，不能 CONFIRM 映射。",
    };
  }
  if (input.instruction.reviewStatus !== "APPROVED") {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_INSTRUCTION_NOT_APPROVED",
      message: "说明书未 APPROVED，不能 CONFIRM 映射。",
    };
  }
  if (!canUseDrugInstructionSource(input.release, input.now)) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_SOURCE_NOT_USABLE",
      message:
        "来源不满足西药说明书可用谓词（不得放宽 FIRST_PARTY_CLINIC_AUTHORED）。",
    };
  }
  if (!hasValidKnowledgeReleaseSource(input.release, input.now, true)) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_SOURCE_REVIEW_INVALID",
      message: "来源核验/独审元数据不满足既有 hasValidKnowledgeReleaseSource。",
    };
  }
  if (!hasIndependentDrugInstructionReview(input.instruction, input.release)) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_INDEPENDENT_REVIEW_REQUIRED",
      message: "说明书缺少既有独立审阅证据。",
    };
  }
  if (
    !drugInstructionMatchesSource(
      input.instruction,
      input.release,
      input.drugs,
      input.now,
    )
  ) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_INSTRUCTION_SOURCE_MISMATCH",
      message: "说明书与 release/产品身份未通过 drugInstructionMatchesSource。",
    };
  }
  return true;
}

export function assertPlatformTargetMatchesInstruction(input: {
  instruction: StructuredDrugInstruction;
  release: KnowledgeReleaseSource;
  snapshot: PlatformProductInstructionVersionSnapshot;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  now?: Date;
}):
  | { ok: true; platformGate: ClinicPlatformSourceAdoptionPlatformGate }
  | ClinicInstructionOriginMappingPolicyFailure {
  const platformGate = evaluateSelectedPlatformProductInstructionForAdoption({
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
    snapshot: input.snapshot,
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
  if (!platformGate.currentlyEligible) {
    return {
      ok: false,
      code:
        platformGate.abstentionCode ??
        "INSTRUCTION_ORIGIN_MAPPING_PLATFORM_INELIGIBLE",
      message:
        platformGate.abstentionMessage ??
        "平台产品说明书当前不可用或条件不满足，不能 CONFIRM 映射。",
    };
  }

  const instructionHash = input.instruction.sourceFileSha256;
  const provenanceHash = input.release.sourceProvenance?.sourceFileSha256;
  if (
    !isKnowledgeSha256(instructionHash ?? "") ||
    !isKnowledgeSha256(provenanceHash ?? "") ||
    instructionHash !== input.contentSha256 ||
    provenanceHash !== input.contentSha256 ||
    input.snapshot.contentSha256 !== input.contentSha256
  ) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_RAW_HASH_MISMATCH",
      message: clinicInstructionOriginMappingCopy.hashMustAgree,
    };
  }

  if (input.release.licenseKind === "SYNTHETIC_TEST_ONLY") {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_SYNTHETIC_CANNOT_AUTHORIZE_REAL",
      message: "合成测试来源不得映射为正式平台产品说明书版本。",
    };
  }

  const fields: Array<[string | null | undefined, string]> = [
    [input.instruction.approvalNumber, input.snapshot.approvalNumber],
    [input.instruction.genericName, input.snapshot.genericName],
    [input.instruction.dosageForm, input.snapshot.dosageForm],
    [input.instruction.strength, input.snapshot.strength],
    [input.instruction.manufacturer, input.snapshot.manufacturer],
  ];
  for (const [left, right] of fields) {
    if (typeof left !== "string" || !left.trim() || left !== right) {
      return {
        ok: false,
        code: "INSTRUCTION_ORIGIN_MAPPING_PRODUCT_IDENTITY_MISMATCH",
        message:
          "说明书/产品身份字段与平台产品说明书版本不一致；禁止仅凭药名或 drugCode 绑定。",
      };
    }
  }

  return { ok: true, platformGate };
}

export function applyInstructionOriginMappingDecision(input: {
  current: ClinicInstructionOriginMappingRecord | null;
  decision: ClinicInstructionOriginMappingDecision;
  expectedRevision: number;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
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
      next: ClinicInstructionOriginMappingRecord;
      receipt: Omit<
        ClinicInstructionOriginMappingDecisionReceipt,
        "operationId"
      >;
    }
  | ClinicInstructionOriginMappingPolicyFailure {
  const currentRevision = input.current?.revision ?? 0;
  if (currentRevision !== input.expectedRevision) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
      message: "expectedRevision 与当前映射修订不一致，请重新加载。",
    };
  }

  if (input.decision === "REVOKE") {
    if (!input.current || input.current.status !== "BOUND") {
      return {
        ok: false,
        code: "INSTRUCTION_ORIGIN_MAPPING_TRANSITION_CONFLICT",
        message: "仅已 BOUND 的映射可 REVOKE；不得静默创建 BOUND 行。",
      };
    }
    const next: ClinicInstructionOriginMappingRecord = {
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
        practitionerReference: next.practitionerReference,
        actorId: next.actorId,
        decidedAt: next.decidedAt,
        correlationId: next.correlationId,
      },
    };
  }

  if (
    !input.sourceId ||
    !input.versionId ||
    !input.contentSha256 ||
    !isKnowledgeSha256(input.contentSha256)
  ) {
    return {
      ok: false,
      code: "INSTRUCTION_ORIGIN_MAPPING_VALIDATION_ERROR",
      message: "CONFIRM 缺少精确平台目标 tuple。",
    };
  }

  const next: ClinicInstructionOriginMappingRecord = {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    knowledgeReleaseId: input.knowledgeReleaseId,
    instructionId: input.instructionId,
    status: "BOUND",
    revision: currentRevision + 1,
    catalogKind: CLINIC_INSTRUCTION_ORIGIN_MAPPING_CATALOG_KIND,
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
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
      toStatus: "BOUND",
      fromRevision: currentRevision,
      toRevision: next.revision,
      knowledgeReleaseId: next.knowledgeReleaseId,
      instructionId: next.instructionId,
      catalogKind: next.catalogKind,
      sourceId: next.sourceId,
      versionId: next.versionId,
      contentSha256: next.contentSha256,
      practitionerReference: next.practitionerReference,
      actorId: next.actorId,
      decidedAt: next.decidedAt,
      correlationId: next.correlationId,
    },
  };
}
