import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import {
  stageClinicAuthoredFormula,
  type StageClinicAuthoredFormulaResult,
} from "./knowledge-clinic-formula.js";
import type { KnowledgeReviewIdentityRow } from "./knowledge-review.js";
import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  isKnowledgeCatalogUuid,
  isKnowledgeWriteOutcomeUnknownError,
  type KnowledgeIngestionAuditRecord,
} from "./knowledge-western-ingestion.js";

const authorUnknownMessage =
  "诊所自有方剂提交结果无法确认，请按原 auditId 与 releaseId 核对批次状态，不要换新键盲重试。手工病历和开方仍可用。";
const authorUnchangedMessage =
  "诊所自有方剂审计写入失败，未保存草稿。手工病历和开方仍可用。";

export async function listApprovedClinicHerbIdentities(input: {
  tenantId: string;
  clinicId: string;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<KnowledgeReviewIdentityRow[]> {
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const herbs: KnowledgeReviewIdentityRow[] = [];
  const seen = new Set<string>();
  for (const release of releases) {
    if (release.status !== "ACTIVE" || release.reviewStatus !== "APPROVED") {
      continue;
    }
    const rows = await input.repository.listIdentityRows({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      releaseId: release.id,
      reviewStatus: "APPROVED",
    });
    for (const row of rows) {
      if (row.kind !== "herb" || seen.has(row.code)) continue;
      seen.add(row.code);
      herbs.push(row);
    }
  }
  return herbs;
}

function unknownResult(
  staged: Extract<StageClinicAuthoredFormulaResult, { ok: true }>,
): Extract<StageClinicAuthoredFormulaResult, { ok: false }> {
  return {
    ok: false,
    code: "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
    message: authorUnknownMessage,
    audit: staged.audit,
  };
}

async function confirmAuthoredWrite(
  repository: KnowledgeReferenceCatalogRepository,
  staged: Extract<StageClinicAuthoredFormulaResult, { ok: true }>,
): Promise<boolean> {
  const current = await repository.getRelease({
    tenantId: staged.release.tenantId,
    clinicId: staged.release.clinicId,
    releaseId: staged.release.id,
  });
  const audits = await repository.listAudits({
    tenantId: staged.release.tenantId,
    clinicId: staged.release.clinicId,
  });
  const confirmed = audits.find((row) => row.id === staged.audit.id);
  return (
    current !== null &&
    current.status === "STAGED" &&
    current.reviewStatus === "DRAFT" &&
    confirmed !== undefined &&
    confirmed.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED" &&
    confirmed.failureCode === null
  );
}

export async function authorClinicFormula(input: {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  authoredAt: string;
  formulaCode: string;
  formulaName: string;
  composition: Array<{
    herbCode: string;
    role: "JUN" | "CHEN" | "ZUO" | "SHI";
  }>;
  repository: KnowledgeReferenceCatalogRepository;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
}): Promise<StageClinicAuthoredFormulaResult> {
  if (
    !isKnowledgeCatalogUuid(input.releaseId) ||
    !isKnowledgeCatalogUuid(input.auditId)
  ) {
    return {
      ok: false,
      code: "KNOWLEDGE_ROW_INVALID",
      message: "releaseId 与 auditId 必须是 UUID。",
      audit: {
        id: input.auditId,
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
        releaseId: input.releaseId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        datasetId: "",
        contentSha256: null,
        rowCount: 0,
        failureCode: "KNOWLEDGE_ROW_INVALID",
        recordedAt: input.authoredAt,
      },
    };
  }

  const profile = input.clinicMedicalProfileRepository
    ? await input.clinicMedicalProfileRepository.find({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
      })
    : null;
  const herbs = await listApprovedClinicHerbIdentities({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    repository: input.repository,
  });
  const existing = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const staged = stageClinicAuthoredFormula({
    releaseId: input.releaseId,
    auditId: input.auditId,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    correlationId: input.correlationId,
    authoredAt: input.authoredAt,
    formulaCode: input.formulaCode,
    formulaName: input.formulaName,
    composition: input.composition,
    medicineType: profile?.medicineType ?? null,
    clinicConfigured: Boolean(profile),
    approvedHerbCodes: herbs.map((row) => row.code),
    existingReleases: existing.map((release) => ({
      tenantId: release.tenantId,
      clinicId: release.clinicId,
      datasetId: release.datasetId,
      status: release.status,
      contentSha256: release.contentSha256,
    })),
  });
  if (!staged.ok) {
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  try {
    await input.repository.saveStagedRelease({
      release: staged.release,
      formulas: [staged.formula],
      audit: staged.audit,
    });
    return staged;
  } catch (error) {
    if (isKnowledgeWriteOutcomeUnknownError(error)) {
      if (await confirmAuthoredWrite(input.repository, staged)) {
        return staged;
      }
      return unknownResult(staged);
    }
    if (
      error instanceof KnowledgeContentHashConflictError ||
      error instanceof KnowledgeIdentityConflictError
    ) {
      const conflictCode =
        error instanceof KnowledgeContentHashConflictError
          ? ("KNOWLEDGE_CONTENT_HASH_CONFLICT" as const)
          : ("KNOWLEDGE_ID_CONFLICT" as const);
      const conflictAudit: KnowledgeIngestionAuditRecord = {
        ...staged.audit,
        eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
        failureCode: conflictCode,
        contentSha256: null,
        rowCount: 0,
      };
      await input.repository.persistAudit(conflictAudit);
      return {
        ok: false,
        code: conflictCode,
        message: error.message,
        audit: conflictAudit,
      };
    }
    const failureAudit: KnowledgeIngestionAuditRecord = {
      ...staged.audit,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
      failureCode: "KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED",
      contentSha256: null,
      rowCount: 0,
    };
    if (error instanceof KnowledgeImportPersistError) {
      try {
        await input.repository.persistAudit(failureAudit);
      } catch {
        if (await confirmAuthoredWrite(input.repository, staged)) {
          return staged;
        }
        return unknownResult(staged);
      }
      if (await confirmAuthoredWrite(input.repository, staged)) {
        return unknownResult(staged);
      }
      return {
        ok: false,
        code: "KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED",
        message: authorUnchangedMessage,
        audit: failureAudit,
      };
    }
    throw error;
  }
}
