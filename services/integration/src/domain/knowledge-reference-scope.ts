export const PLATFORM_PUBLIC_TENANT_ID = "ten_platform_public";
export const PLATFORM_PUBLIC_CLINIC_ID = "cli_platform_public";

export const knowledgeReleaseVisibilities = [
  "CLINIC_SCOPED",
  "PLATFORM_PUBLIC_CANDIDATE",
] as const;

export type KnowledgeReleaseVisibility =
  (typeof knowledgeReleaseVisibilities)[number];

export const knowledgeInternalSourceKinds = ["INTERNAL"] as const;
export const knowledgeClinicOwnedSourceTypes = ["CLINIC"] as const;

export interface KnowledgeScope {
  tenantId: string;
  clinicId: string;
  visibility: KnowledgeReleaseVisibility;
}

export type KnowledgeScopeDecision =
  | { ok: true }
  | { ok: false; code: string; message: string };

function rejected(code: string, message: string): KnowledgeScopeDecision {
  return { ok: false, code, message };
}

export function isPlatformPublicScope(scope: {
  tenantId: string;
  clinicId: string;
}): boolean {
  return (
    scope.tenantId === PLATFORM_PUBLIC_TENANT_ID &&
    scope.clinicId === PLATFORM_PUBLIC_CLINIC_ID
  );
}

export function evaluateKnowledgeReleaseScope(input: {
  tenantId?: string;
  clinicId?: string;
  visibility: KnowledgeReleaseVisibility;
  sourceKind: string;
}): KnowledgeScopeDecision {
  if (!input.tenantId || !input.clinicId) {
    return rejected(
      "KNOWLEDGE_SCOPE_REQUIRED",
      "知识发布批次必须绑定 tenant_id 与 clinic_id，不得使用空隔离。",
    );
  }

  const publicScope = isPlatformPublicScope({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });

  if (input.visibility === "PLATFORM_PUBLIC_CANDIDATE") {
    if (!publicScope) {
      return rejected(
        "KNOWLEDGE_PUBLIC_SCOPE_MISMATCH",
        "平台公共参考候选必须使用保留的 ten_platform_public / cli_platform_public。",
      );
    }
    if (knowledgeInternalSourceKinds.includes(input.sourceKind as "INTERNAL")) {
      return rejected(
        "KNOWLEDGE_INTERNAL_NOT_PUBLIC",
        "INTERNAL 资料不得发布为平台公共参考。",
      );
    }
    return { ok: true };
  }

  if (publicScope) {
    return rejected(
      "KNOWLEDGE_CLINIC_SCOPE_RESERVED",
      "诊所作用域不得占用平台公共保留租户/诊所标识。",
    );
  }
  return { ok: true };
}

export function evaluateKnowledgeChildScope(input: {
  release: KnowledgeScope;
  tenantId?: string;
  clinicId?: string;
  sourceType?: string;
}): KnowledgeScopeDecision {
  if (!input.tenantId || !input.clinicId) {
    return rejected(
      "KNOWLEDGE_CHILD_SCOPE_REQUIRED",
      "知识子行必须绑定与发布批次相同的 tenant_id 与 clinic_id。",
    );
  }
  if (
    input.tenantId !== input.release.tenantId ||
    input.clinicId !== input.release.clinicId
  ) {
    return rejected(
      "KNOWLEDGE_CROSS_SCOPE_REFERENCE",
      "知识子行不得引用其他租户或诊所的发布批次。",
    );
  }
  if (
    input.release.visibility === "PLATFORM_PUBLIC_CANDIDATE" &&
    input.sourceType !== undefined &&
    knowledgeClinicOwnedSourceTypes.includes(input.sourceType as "CLINIC")
  ) {
    return rejected(
      "KNOWLEDGE_CLINIC_FORMULA_NOT_PUBLIC",
      "诊所自拟方剂不得作为平台公共参考。",
    );
  }
  return { ok: true };
}

export function evaluateKnowledgeDatasetUniqueness(input: {
  existing: Array<{
    tenantId: string;
    clinicId: string;
    datasetId: string;
    status: string;
  }>;
  next: { tenantId: string; clinicId: string; datasetId: string; status: string };
}): KnowledgeScopeDecision {
  if (input.next.status !== "ACTIVE") return { ok: true };
  const conflict = input.existing.some(
    (row) =>
      row.status === "ACTIVE" &&
      row.tenantId === input.next.tenantId &&
      row.clinicId === input.next.clinicId &&
      row.datasetId === input.next.datasetId,
  );
  if (conflict) {
    return rejected(
      "KNOWLEDGE_ACTIVE_DATASET_CONFLICT",
      "同一租户与诊所下同一 dataset 只能有一个 ACTIVE 发布批次。",
    );
  }
  return { ok: true };
}

export function evaluateKnowledgeContentUniqueness(input: {
  existing: Array<{
    tenantId: string;
    clinicId: string;
    contentSha256: string;
  }>;
  next: { tenantId: string; clinicId: string; contentSha256: string };
}): KnowledgeScopeDecision {
  const conflict = input.existing.some(
    (row) =>
      row.tenantId === input.next.tenantId &&
      row.clinicId === input.next.clinicId &&
      row.contentSha256 === input.next.contentSha256,
  );
  if (conflict) {
    return rejected(
      "KNOWLEDGE_CONTENT_HASH_CONFLICT",
      "同一租户与诊所下内容哈希必须唯一。",
    );
  }
  return { ok: true };
}
