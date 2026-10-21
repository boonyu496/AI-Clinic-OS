/**
 * ACI-0482 slice A: clinic adoption of platform shared catalog sources.
 * Official platform verification ≠ clinic clinical adoption ≠ per-patient confirmation.
 * This slice never enables L3/L4 clinical suggestions.
 */

import { createHash } from "node:crypto";
import { isKnowledgeSha256 } from "./knowledge-provenance.js";
import {
  evaluatePlatformKnowledgeSourceCatalog,
  isReadyPlatformKnowledgeSource,
  type PlatformCatalogSourceKind,
  type PlatformKnowledgeSourceVersion,
} from "./platform-knowledge-source.js";

export const clinicPlatformSourceAdoptionCatalogKinds = [
  "PLATFORM_PHARMACOPOEIA",
  "PLATFORM_OFFICIAL_GUIDANCE",
  "PLATFORM_CLASSIC",
  "PLATFORM_PRODUCT_INSTRUCTION",
] as const;

export type ClinicPlatformSourceAdoptionCatalogKind =
  (typeof clinicPlatformSourceAdoptionCatalogKinds)[number];

/** A-slice catalog kinds that map onto platform_knowledge_source_version. */
export const clinicPlatformCatalogSourceAdoptionKinds = [
  "PLATFORM_PHARMACOPOEIA",
  "PLATFORM_OFFICIAL_GUIDANCE",
  "PLATFORM_CLASSIC",
] as const;

export type ClinicPlatformCatalogSourceAdoptionKind =
  (typeof clinicPlatformCatalogSourceAdoptionKinds)[number];

/** Reserved for future illegal kinds; PRODUCT is supported in slice B. */
export const unsupportedClinicPlatformSourceAdoptionCatalogKinds = [
  "PLATFORM_UNKNOWN_KIND",
] as const;

export type UnsupportedClinicPlatformSourceAdoptionCatalogKind =
  (typeof unsupportedClinicPlatformSourceAdoptionCatalogKinds)[number];

export const clinicPlatformSourceAdoptionStatuses = [
  "PENDING",
  "ADOPTED",
  "REJECTED",
  "REVOKED",
] as const;

export type ClinicPlatformSourceAdoptionStatus =
  (typeof clinicPlatformSourceAdoptionStatuses)[number];

export const clinicPlatformSourceAdoptionDecisions = [
  "ADOPT",
  "REJECT",
  "REVOKE",
] as const;

export type ClinicPlatformSourceAdoptionDecision =
  (typeof clinicPlatformSourceAdoptionDecisions)[number];

export const clinicPlatformSourceAdoptionCopy = {
  notSigning:
    "纳入决策不是签署、开方或启用候选推荐；患者当次确认仍须单独完成。",
  clinicalSuggestionsDisabled:
    "本切片无论是否 ADOPTED，clinicalSuggestionsEnabled 恒为 false；L3/L4 未激活。",
  platformIneligible:
    "平台来源当前不可用、冲突、过期、许可不足或哈希不匹配，不得 ADOPT。",
  withdrawalAllowedWhileIneligible:
    "REJECT/REVOKE 不受平台来源失效阻挡；撤回从不授予临床使用。",
  productInstructionUnsupported: "未知或不支持的 catalogKind。",
} as const;

const APPLICABILITY_MAX = 500;
const DECISION_NOTE_MAX = 1000;

const catalogKindToSourceKind: Record<
  ClinicPlatformCatalogSourceAdoptionKind,
  PlatformCatalogSourceKind
> = {
  PLATFORM_PHARMACOPOEIA: "PHARMACOPOEIA",
  PLATFORM_OFFICIAL_GUIDANCE: "OFFICIAL_GUIDANCE",
  PLATFORM_CLASSIC: "CLASSIC",
};

export function isClinicPlatformSourceAdoptionCatalogKind(
  value: string,
): value is ClinicPlatformSourceAdoptionCatalogKind {
  return (
    clinicPlatformSourceAdoptionCatalogKinds as readonly string[]
  ).includes(value);
}

export function isClinicPlatformCatalogSourceAdoptionKind(
  value: string,
): value is ClinicPlatformCatalogSourceAdoptionKind {
  return (
    clinicPlatformCatalogSourceAdoptionKinds as readonly string[]
  ).includes(value);
}

export function isUnsupportedClinicPlatformSourceAdoptionCatalogKind(
  value: string,
): value is UnsupportedClinicPlatformSourceAdoptionCatalogKind {
  return (
    unsupportedClinicPlatformSourceAdoptionCatalogKinds as readonly string[]
  ).includes(value);
}

export function isPlatformProductInstructionAdoptionKind(
  value: string,
): value is "PLATFORM_PRODUCT_INSTRUCTION" {
  return value === "PLATFORM_PRODUCT_INSTRUCTION";
}

export function mapCatalogKindToSourceKind(
  catalogKind: ClinicPlatformCatalogSourceAdoptionKind,
): PlatformCatalogSourceKind {
  return catalogKindToSourceKind[catalogKind];
}

export function mapSourceKindToCatalogKind(
  sourceKind: PlatformCatalogSourceKind,
): ClinicPlatformCatalogSourceAdoptionKind {
  switch (sourceKind) {
    case "PHARMACOPOEIA":
      return "PLATFORM_PHARMACOPOEIA";
    case "OFFICIAL_GUIDANCE":
      return "PLATFORM_OFFICIAL_GUIDANCE";
    case "CLASSIC":
      return "PLATFORM_CLASSIC";
  }
}

export interface ClinicPlatformSourceAdoptionKey {
  tenantId: string;
  clinicId: string;
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
}

export interface ClinicPlatformSourceAdoptionRecord extends ClinicPlatformSourceAdoptionKey {
  status: ClinicPlatformSourceAdoptionStatus;
  revision: number;
  applicability: string;
  decisionNote: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  correlationId: string | null;
}

export interface ClinicPlatformSourceAdoptionPlatformGate {
  currentlyEligible: boolean;
  ready: boolean;
  catalogState:
    | "ready"
    | "not-configured"
    | "stale"
    | "conflict"
    | "insufficient"
    | "unavailable"
    | "selected-mismatch";
  abstentionCode: string | null;
  abstentionMessage: string | null;
  reason: string | null;
}

export interface PublicClinicPlatformSourceAdoption {
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  status: ClinicPlatformSourceAdoptionStatus;
  revision: number;
  applicability: string | null;
  decisionNote: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  effectiveForClinic: boolean;
  clinicalSuggestionsEnabled: false;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
}

export interface ClinicPlatformSourceAdoptionDecisionReceipt {
  operationId: string;
  decision: ClinicPlatformSourceAdoptionDecision;
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  fromStatus: ClinicPlatformSourceAdoptionStatus;
  toStatus: ClinicPlatformSourceAdoptionStatus;
  fromRevision: number;
  toRevision: number;
  applicability: string;
  decisionNote: string | null;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
}

export type ClinicPlatformSourceAdoptionPolicyFailure = {
  ok: false;
  code: string;
  message: string;
};

function requiredText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function defaultPendingAdoption(
  key: ClinicPlatformSourceAdoptionKey,
): ClinicPlatformSourceAdoptionRecord {
  return {
    ...key,
    status: "PENDING",
    revision: 0,
    applicability: "",
    decisionNote: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    correlationId: null,
  };
}

export function validateAdoptionDecisionInput(input: {
  catalogKind: string;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  decision: string;
  expectedStatus: string;
  expectedRevision: number;
  applicability: string;
  decisionNote?: string | null;
}):
  | {
      ok: true;
      catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
      sourceId: string;
      versionId: string;
      contentSha256: string;
      decision: ClinicPlatformSourceAdoptionDecision;
      expectedStatus: ClinicPlatformSourceAdoptionStatus;
      expectedRevision: number;
      applicability: string;
      decisionNote: string | null;
    }
  | ClinicPlatformSourceAdoptionPolicyFailure {
  if (isUnsupportedClinicPlatformSourceAdoptionCatalogKind(input.catalogKind)) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_UNSUPPORTED_KIND",
      message: clinicPlatformSourceAdoptionCopy.productInstructionUnsupported,
    };
  }
  if (!isClinicPlatformSourceAdoptionCatalogKind(input.catalogKind)) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_UNKNOWN_KIND",
      message: "未知或不支持的 catalogKind。",
    };
  }
  if (!requiredText(input.sourceId) || !requiredText(input.versionId)) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_KEY",
      message: "sourceId/versionId 不得为空。",
    };
  }
  if (!isKnowledgeSha256(input.contentSha256)) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_HASH",
      message: "contentSha256 必须为 64 位小写十六进制。",
    };
  }
  if (
    !(clinicPlatformSourceAdoptionDecisions as readonly string[]).includes(
      input.decision,
    )
  ) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_DECISION",
      message: "decision 仅允许 ADOPT|REJECT|REVOKE。",
    };
  }
  if (
    !(clinicPlatformSourceAdoptionStatuses as readonly string[]).includes(
      input.expectedStatus,
    )
  ) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_EXPECTED_STATUS",
      message: "expectedStatus 无效。",
    };
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_EXPECTED_REVISION",
      message: "expectedRevision 须为非负整数。",
    };
  }
  const applicability = input.applicability?.trim() ?? "";
  if (applicability.length === 0 || applicability.length > APPLICABILITY_MAX) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_INVALID_APPLICABILITY",
      message: `applicability 须为非空且不超过 ${APPLICABILITY_MAX} 字符。`,
    };
  }
  let decisionNote: string | null = null;
  if (input.decisionNote != null && input.decisionNote !== "") {
    const note = input.decisionNote.trim();
    if (note.length === 0 || note.length > DECISION_NOTE_MAX) {
      return {
        ok: false,
        code: "PLATFORM_SOURCE_ADOPTION_INVALID_NOTE",
        message: `decisionNote 若提供须非空且不超过 ${DECISION_NOTE_MAX} 字符。`,
      };
    }
    decisionNote = note;
  }
  return {
    ok: true,
    catalogKind: input.catalogKind,
    sourceId: input.sourceId.trim(),
    versionId: input.versionId.trim(),
    contentSha256: input.contentSha256,
    decision: input.decision as ClinicPlatformSourceAdoptionDecision,
    expectedStatus: input.expectedStatus as ClinicPlatformSourceAdoptionStatus,
    expectedRevision: input.expectedRevision,
    applicability,
    decisionNote,
  };
}

export function nextAdoptionStatus(
  current: ClinicPlatformSourceAdoptionStatus,
  decision: ClinicPlatformSourceAdoptionDecision,
):
  | { ok: true; next: ClinicPlatformSourceAdoptionStatus }
  | ClinicPlatformSourceAdoptionPolicyFailure {
  if (decision === "ADOPT") {
    if (
      current === "PENDING" ||
      current === "REJECTED" ||
      current === "REVOKED"
    ) {
      return { ok: true, next: "ADOPTED" };
    }
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_TRANSITION_CONFLICT",
      message: "当前状态不允许再次 ADOPT；已 ADOPTED 须先 REVOKE。",
    };
  }
  if (decision === "REJECT") {
    if (current === "PENDING") {
      return { ok: true, next: "REJECTED" };
    }
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_TRANSITION_CONFLICT",
      message: "仅 PENDING 可 REJECT。",
    };
  }
  if (decision === "REVOKE") {
    if (current === "ADOPTED") {
      return { ok: true, next: "REVOKED" };
    }
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_TRANSITION_CONFLICT",
      message: "仅 ADOPTED 可 REVOKE。",
    };
  }
  return {
    ok: false,
    code: "PLATFORM_SOURCE_ADOPTION_INVALID_DECISION",
    message: "未知决策。",
  };
}

export function assertCasMatch(input: {
  current: ClinicPlatformSourceAdoptionRecord;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
}): true | ClinicPlatformSourceAdoptionPolicyFailure {
  if (
    input.current.status !== input.expectedStatus ||
    input.current.revision !== input.expectedRevision
  ) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
      message: "expectedStatus/expectedRevision 与当前决策不一致，请重新加载。",
    };
  }
  return true;
}

/**
 * Evaluate whether the selected platform catalog version may be ADOPTed.
 * Reuses isReadyPlatformKnowledgeSource + evaluatePlatformKnowledgeSourceCatalog
 * conflict/ready semantics without mutating catalog repository contracts.
 */
export function evaluateSelectedPlatformSourceForAdoption(input: {
  catalogKind: ClinicPlatformCatalogSourceAdoptionKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  records: readonly PlatformKnowledgeSourceVersion[];
  now?: Date;
}): ClinicPlatformSourceAdoptionPlatformGate {
  const now = input.now ?? new Date();
  const expectedKind = mapCatalogKindToSourceKind(input.catalogKind);
  const selected = input.records.find(
    (record) =>
      record.sourceId === input.sourceId &&
      record.versionId === input.versionId,
  );

  if (!selected) {
    return {
      currentlyEligible: false,
      ready: false,
      catalogState: "not-configured",
      abstentionCode: "PLATFORM_SOURCE_ADOPTION_SOURCE_MISSING",
      abstentionMessage: "平台未登记所选来源版本。",
      reason: "missing",
    };
  }

  if (selected.sourceKind !== expectedKind) {
    return {
      currentlyEligible: false,
      ready: false,
      catalogState: "selected-mismatch",
      abstentionCode: "PLATFORM_SOURCE_ADOPTION_KIND_MISMATCH",
      abstentionMessage: "catalogKind 与平台 sourceKind 不一致。",
      reason: "kind-mismatch",
    };
  }

  if (
    !isKnowledgeSha256(selected.contentSha256) ||
    selected.contentSha256 !== input.contentSha256
  ) {
    return {
      currentlyEligible: false,
      ready: false,
      catalogState: "selected-mismatch",
      abstentionCode: "PLATFORM_SOURCE_ADOPTION_HASH_MISMATCH",
      abstentionMessage: "contentSha256 与平台登记原文哈希不一致。",
      reason: "hash-mismatch",
    };
  }

  if (selected.isSyntheticTestOnly) {
    return {
      currentlyEligible: false,
      ready: false,
      catalogState: "insufficient",
      abstentionCode: "PLATFORM_SOURCE_ADOPTION_SYNTHETIC_DENIED",
      abstentionMessage: "合成测试来源不得 ADOPT 为诊所临床纳入。",
      reason: "synthetic",
    };
  }

  const readySelected = isReadyPlatformKnowledgeSource(selected, now);
  const catalog = evaluatePlatformKnowledgeSourceCatalog(input.records, now);

  if (catalog.state === "conflict") {
    const sameSourceReady = catalog.sources.filter(
      (source) => source.sourceId === input.sourceId,
    );
    if (sameSourceReady.length > 1) {
      return {
        currentlyEligible: false,
        ready: false,
        catalogState: "conflict",
        abstentionCode:
          catalog.abstention?.code ?? "PLATFORM_KNOWLEDGE_SOURCE_CONFLICT",
        abstentionMessage:
          catalog.abstention?.message ??
          clinicPlatformSourceAdoptionCopy.platformIneligible,
        reason: "canonical-conflict",
      };
    }
  }

  if (!readySelected) {
    const reason =
      selected.currentlyEligible === false
        ? "invalidated"
        : selected.publicationStatus !== "ACTIVE"
          ? "publication"
          : selected.licenseStatus !== "AUTHORIZED"
            ? "license"
            : selected.effectiveDate &&
                Date.parse(selected.effectiveDate) > now.getTime()
              ? "not-yet-effective"
              : selected.validUntil &&
                  Date.parse(selected.validUntil) <= now.getTime()
                ? "expired"
                : "not-ready";
    return {
      currentlyEligible: false,
      ready: false,
      catalogState:
        catalog.state === "unavailable" ? "unavailable" : "insufficient",
      abstentionCode: "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
      abstentionMessage: clinicPlatformSourceAdoptionCopy.platformIneligible,
      reason,
    };
  }

  if (
    catalog.state === "conflict" &&
    catalog.sources.some((s) => s.sourceId === input.sourceId)
  ) {
    const identities = new Set(
      catalog.sources
        .filter((s) => s.sourceId === input.sourceId)
        .map((s) => s.contentSha256 ?? s.versionId),
    );
    if (identities.size > 1) {
      return {
        currentlyEligible: false,
        ready: false,
        catalogState: "conflict",
        abstentionCode: "PLATFORM_KNOWLEDGE_SOURCE_CONFLICT",
        abstentionMessage:
          catalog.abstention?.message ??
          clinicPlatformSourceAdoptionCopy.platformIneligible,
        reason: "canonical-conflict",
      };
    }
  }

  return {
    currentlyEligible: true,
    ready: true,
    catalogState: "ready",
    abstentionCode: null,
    abstentionMessage: null,
    reason: null,
  };
}

export function projectPublicAdoption(input: {
  record: ClinicPlatformSourceAdoptionRecord;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
}): PublicClinicPlatformSourceAdoption {
  const effectiveForClinic =
    input.record.status === "ADOPTED" && input.platformGate.currentlyEligible;
  return {
    catalogKind: input.record.catalogKind,
    sourceId: input.record.sourceId,
    versionId: input.record.versionId,
    contentSha256: input.record.contentSha256,
    status: input.record.status,
    revision: input.record.revision,
    applicability:
      input.record.status === "PENDING" && input.record.revision === 0
        ? input.record.applicability || null
        : input.record.applicability || null,
    decisionNote: input.record.decisionNote,
    practitionerReference: input.record.practitionerReference,
    actorId: input.record.actorId,
    decidedAt: input.record.decidedAt,
    effectiveForClinic,
    clinicalSuggestionsEnabled: false,
    platformGate: input.platformGate,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
  };
}

export function clinicPlatformSourceAdoptionOperationPayload(input: {
  tenantId: string;
  clinicId: string;
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  decision: ClinicPlatformSourceAdoptionDecision;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
  applicability: string;
  decisionNote: string | null;
}): Record<string, unknown> {
  return {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    catalogKind: input.catalogKind,
    sourceId: input.sourceId,
    versionId: input.versionId,
    contentSha256: input.contentSha256,
    decision: input.decision,
    expectedStatus: input.expectedStatus,
    expectedRevision: input.expectedRevision,
    applicability: input.applicability,
    decisionNote: input.decisionNote,
  };
}

export function hashClinicPlatformSourceAdoptionPayload(
  payload: unknown,
): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function applyAdoptionDecision(input: {
  current: ClinicPlatformSourceAdoptionRecord;
  decision: ClinicPlatformSourceAdoptionDecision;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
  applicability: string;
  decisionNote: string | null;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
  practitionerReference: string;
  actorId: string;
  decidedAt: string;
  correlationId: string;
}):
  | {
      ok: true;
      next: ClinicPlatformSourceAdoptionRecord;
      receipt: Omit<ClinicPlatformSourceAdoptionDecisionReceipt, "operationId">;
    }
  | ClinicPlatformSourceAdoptionPolicyFailure {
  const cas = assertCasMatch({
    current: input.current,
    expectedStatus: input.expectedStatus,
    expectedRevision: input.expectedRevision,
  });
  if (cas !== true) return cas;

  const transition = nextAdoptionStatus(input.current.status, input.decision);
  if (!transition.ok) return transition;

  if (input.decision === "ADOPT" && !input.platformGate.currentlyEligible) {
    return {
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
      message:
        input.platformGate.abstentionMessage ??
        clinicPlatformSourceAdoptionCopy.platformIneligible,
    };
  }

  // REJECT/REVOKE intentionally ignore platform ineligibility.
  const nextRevision = input.current.revision + 1;
  const next: ClinicPlatformSourceAdoptionRecord = {
    ...input.current,
    status: transition.next,
    revision: nextRevision,
    applicability: input.applicability,
    decisionNote: input.decisionNote,
    practitionerReference: input.practitionerReference,
    actorId: input.actorId,
    decidedAt: input.decidedAt,
    correlationId: input.correlationId,
  };

  return {
    ok: true,
    next,
    receipt: {
      decision: input.decision,
      catalogKind: input.current.catalogKind,
      sourceId: input.current.sourceId,
      versionId: input.current.versionId,
      contentSha256: input.current.contentSha256,
      fromStatus: input.current.status,
      toStatus: transition.next,
      fromRevision: input.current.revision,
      toRevision: nextRevision,
      applicability: input.applicability,
      decisionNote: input.decisionNote,
      practitionerReference: input.practitionerReference,
      actorId: input.actorId,
      decidedAt: input.decidedAt,
      expectedStatus: input.expectedStatus,
      expectedRevision: input.expectedRevision,
    },
  };
}
