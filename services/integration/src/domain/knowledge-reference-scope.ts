export const knowledgeReleaseVisibilities = ["CLINIC_SCOPED"] as const;

export type KnowledgeReleaseVisibility =
  (typeof knowledgeReleaseVisibilities)[number];

export interface KnowledgeScope {
  tenantId: string;
  clinicId: string;
}

export type KnowledgeScopeDecision =
  { ok: true } | { ok: false; code: string; message: string };

function rejected(code: string, message: string): KnowledgeScopeDecision {
  return { ok: false, code, message };
}

export function evaluateKnowledgeReleaseScope(input: {
  tenantId?: string;
  clinicId?: string;
  visibility?: string;
  sourceKind?: string;
}): KnowledgeScopeDecision {
  if (input.visibility !== undefined && input.visibility !== "CLINIC_SCOPED") {
    return rejected(
      "KNOWLEDGE_PUBLIC_MODEL_NOT_AUTHORIZED",
      "平台公共知识租户模型尚未被接受的 ADR 授权，本切片不得启用、发布或跨诊所消费。",
    );
  }
  if (!input.tenantId || !input.clinicId) {
    return rejected(
      "KNOWLEDGE_SCOPE_REQUIRED",
      "知识发布批次必须绑定 tenant_id 与 clinic_id，不得使用空隔离。",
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
  return { ok: true };
}

export function evaluateKnowledgeDatasetUniqueness(input: {
  existing: Array<{
    tenantId: string;
    clinicId: string;
    datasetId: string;
    status: string;
  }>;
  next: {
    tenantId: string;
    clinicId: string;
    datasetId: string;
    status: string;
  };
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
