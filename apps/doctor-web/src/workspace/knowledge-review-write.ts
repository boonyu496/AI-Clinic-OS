import { ClinicApiError } from "../api/clinic-api";

export type KnowledgePendingWrite = {
  action: "REVIEW" | "PUBLISH" | "AUTHOR";
  releaseId: string;
  auditId: string;
  decision?: "APPROVE" | "REJECT";
};

export function isKnowledgeWriteOutcomeUnknown(error: unknown): boolean {
  if (error instanceof ClinicApiError) {
    return (
      error.code === "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN" ||
      error.code === "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN" ||
      error.code === "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN"
    );
  }
  if (!(error instanceof Error)) {
    return false;
  }
  return /failed to execute ['"]json['"]|unexpected end of json|failed to fetch|networkerror|load failed/i.test(
    error.message,
  );
}

export function knowledgeWriteLanded(
  pending: KnowledgePendingWrite,
  release: { id: string; status: string; reviewStatus: string },
): boolean {
  if (release.id !== pending.releaseId) {
    return false;
  }
  if (pending.action === "PUBLISH") {
    return release.status === "ACTIVE";
  }
  if (pending.action === "AUTHOR") {
    return release.status === "STAGED" && release.reviewStatus === "DRAFT";
  }
  if (pending.decision === "REJECT") {
    return release.reviewStatus === "REJECTED";
  }
  return release.reviewStatus === "APPROVED";
}

export function knowledgeWriteUnknownMessage(auditId: string): string {
  return `提交结果无法确认。操作 ID ${auditId}。请先只读核对批次状态，不要换新操作 ID 重试。手工病历和开方仍可用。`;
}
