import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type {
  KnowledgeReferenceCatalogRepository,
  RegisterClinicFormulaIntentInput,
} from "../ports/knowledge-reference-catalog-repository.js";
import {
  ambiguousHerbCodes,
  clinicAuthoredFormulaPayloadHash,
  KnowledgeClinicFormulaGuardError,
  KnowledgeClinicFormulaIdempotencyConflictError,
  KnowledgeClinicFormulaWritePendingError,
  officialHerbIdentityCode,
  stageClinicAuthoredFormula,
  type ClinicAuthoredFormulaCompositionItem,
  type ClinicAuthoredHerbIdentity,
  type ClinicFormulaOperationReceipt,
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
  type KnowledgeReferenceReleaseRecord,
} from "./knowledge-western-ingestion.js";

const authorUnknownMessage =
  "诊所自有方剂提交结果无法确认，请按原 auditId、releaseId 与 payloadHash 核对操作回执，不要换新键盲重试。手工病历和开方仍可用。";
const authorUnchangedMessage =
  "诊所自有方剂审计写入失败，未保存草稿。手工病历和开方仍可用。";

export async function listApprovedClinicHerbIdentities(input: {
  tenantId: string;
  clinicId: string;
  repository: KnowledgeReferenceCatalogRepository;
}): Promise<ClinicAuthoredHerbIdentity[]> {
  const releases = await input.repository.listReleases({
    tenantId: input.tenantId,
    clinicId: input.clinicId,
  });
  const herbs: ClinicAuthoredHerbIdentity[] = [];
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
      const identity = toApprovedHerbIdentity(row, release);
      if (identity) herbs.push(identity);
    }
  }
  return herbs;
}

function toApprovedHerbIdentity(
  row: KnowledgeReviewIdentityRow,
  release: { id: string; versionLabel: string },
): ClinicAuthoredHerbIdentity | null {
  if (row.kind !== "herb") return null;
  const code = officialHerbIdentityCode(row.officialCode ?? row.code);
  const sourceRowId = row.id;
  const sourceReleaseId = row.releaseId ?? release.id;
  if (
    !code ||
    !sourceRowId ||
    !isKnowledgeCatalogUuid(sourceRowId) ||
    !isKnowledgeCatalogUuid(sourceReleaseId)
  ) {
    return null;
  }
  return {
    code,
    displayName: row.displayName,
    sourceReleaseId,
    sourceRowId,
    sourceVersionLabel: row.sourceVersionLabel ?? release.versionLabel,
  };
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
  const receipt = await repository.findClinicFormulaReceipt({
    tenantId: staged.release.tenantId,
    clinicId: staged.release.clinicId,
    actorId: staged.audit.actorId,
    auditId: staged.audit.id,
  });
  if (
    receipt?.status === "SUCCEEDED" &&
    receipt.releaseId === staged.release.id &&
    receipt.payloadHash === staged.payloadHash
  ) {
    return true;
  }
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
    confirmed.failureCode === null &&
    confirmed.contentSha256 === staged.payloadHash
  );
}

async function replayFromReceipt(
  repository: KnowledgeReferenceCatalogRepository,
  receipt: ClinicFormulaOperationReceipt,
  actorRole: string,
): Promise<Extract<StageClinicAuthoredFormulaResult, { ok: true }> | null> {
  const release = await repository.getRelease({
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    releaseId: receipt.releaseId,
  });
  const formulas = await repository.listFormulas({
    tenantId: receipt.tenantId,
    clinicId: receipt.clinicId,
    releaseId: receipt.releaseId,
  });
  const formula = formulas[0];
  if (!release || !formula) return null;
  return {
    ok: true,
    release: {
      id: release.id,
      tenantId: release.tenantId,
      clinicId: release.clinicId,
      datasetId: release.datasetId,
      sourceKind:
        release.sourceKind as KnowledgeReferenceReleaseRecord["sourceKind"],
      title: release.title,
      publisher: release.publisher,
      versionLabel: release.versionLabel,
      licenseKind:
        release.licenseKind as KnowledgeReferenceReleaseRecord["licenseKind"],
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: release.contentSha256,
      rowCount: release.rowCount,
      status: release.status,
      reviewStatus: release.reviewStatus,
      importedBy: receipt.actorId,
      importedAt: receipt.createdAt,
      reviewedBy: release.reviewedBy,
      reviewedAt: release.reviewedAt,
      isPatientRecord: false,
    },
    formula,
    payloadHash: receipt.payloadHash,
    replayed: true,
    audit: {
      id: receipt.auditId,
      tenantId: receipt.tenantId,
      clinicId: receipt.clinicId,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
      releaseId: receipt.releaseId,
      actorId: receipt.actorId,
      actorRole,
      correlationId: receipt.correlationId,
      datasetId: release.datasetId,
      contentSha256: receipt.payloadHash,
      rowCount: 1,
      failureCode: null,
      recordedAt: receipt.createdAt,
    },
  };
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
  composition: ClinicAuthoredFormulaCompositionItem[];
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

  const payloadHash = clinicAuthoredFormulaPayloadHash(input);
  const intentInput: RegisterClinicFormulaIntentInput = {
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    actorId: input.actorId,
    auditId: input.auditId,
    releaseId: input.releaseId,
    payloadHash,
    formulaCode: input.formulaCode,
    formulaName: input.formulaName,
    correlationId: input.correlationId,
    recordedAt: input.authoredAt,
  };

  try {
    const registered =
      await input.repository.registerClinicFormulaIntent(intentInput);
    if (registered.kind === "replay") {
      const replayed = await replayFromReceipt(
        input.repository,
        registered.receipt,
        input.actorRole,
      );
      if (replayed) return replayed;
    }
    if (registered.kind === "unknown") {
      return {
        ok: false,
        code: "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
        message: authorUnknownMessage,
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
          contentSha256: payloadHash,
          rowCount: 0,
          failureCode: "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
          recordedAt: input.authoredAt,
        },
      };
    }
  } catch (error) {
    if (error instanceof KnowledgeClinicFormulaIdempotencyConflictError) {
      return failureFromError(input, error.code, error.message);
    }
    if (error instanceof KnowledgeClinicFormulaWritePendingError) {
      return failureFromError(input, error.code, error.message);
    }
    throw error;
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
    approvedHerbIdentities: herbs,
    existingReleases: existing.map((release) => ({
      id: release.id,
      tenantId: release.tenantId,
      clinicId: release.clinicId,
      datasetId: release.datasetId,
      status: release.status,
      contentSha256: release.contentSha256,
    })),
  });
  if (!staged.ok) {
    await input.repository.clearClinicFormulaIntent(intentInput);
    await input.repository.persistAudit(staged.audit);
    return staged;
  }
  try {
    const saved = await input.repository.saveClinicAuthoredFormula({
      release: staged.release,
      formula: staged.formula,
      audit: staged.audit,
      payloadHash: staged.payloadHash,
      actorId: input.actorId,
      herbSources: staged.formula.composition.map((part) => ({
        code: part.herbCode,
        displayName:
          herbs.find(
            (herb) =>
              herb.sourceRowId === part.sourceRowId &&
              herb.sourceReleaseId === part.sourceReleaseId,
          )?.displayName ?? part.herbCode,
        sourceReleaseId: part.sourceReleaseId ?? "",
        sourceRowId: part.sourceRowId ?? "",
        sourceVersionLabel: part.sourceVersionLabel ?? "",
      })),
      readMedicineType: async () => {
        const current = input.clinicMedicalProfileRepository
          ? await input.clinicMedicalProfileRepository.find({
              tenantId: input.tenantId,
              clinicId: input.clinicId,
            })
          : null;
        return current
          ? { configured: true, medicineType: current.medicineType }
          : { configured: false, medicineType: null };
      },
    });
    return saved.replayed ? { ...staged, replayed: true } : staged;
  } catch (error) {
    if (error instanceof KnowledgeClinicFormulaGuardError) {
      await input.repository.clearClinicFormulaIntent(intentInput);
      const guardAudit: KnowledgeIngestionAuditRecord = {
        ...staged.audit,
        eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
        failureCode: error.code,
        contentSha256: null,
        rowCount: 0,
      };
      await input.repository.persistAudit(guardAudit);
      return {
        ok: false,
        code: error.code,
        message: error.message,
        audit: guardAudit,
      };
    }
    if (error instanceof KnowledgeClinicFormulaIdempotencyConflictError) {
      await input.repository.clearClinicFormulaIntent(intentInput);
      return failureFromError(input, error.code, error.message, staged.audit);
    }
    if (isKnowledgeWriteOutcomeUnknownError(error)) {
      if (await confirmAuthoredWrite(input.repository, staged)) {
        return staged;
      }
      await input.repository.markClinicFormulaOutcomeUnknown(intentInput);
      return unknownResult(staged);
    }
    if (
      error instanceof KnowledgeContentHashConflictError ||
      error instanceof KnowledgeIdentityConflictError
    ) {
      const replayed = await replayFromReceipt(
        input.repository,
        {
          tenantId: input.tenantId,
          clinicId: input.clinicId,
          actorId: input.actorId,
          auditId: input.auditId,
          releaseId: input.releaseId,
          payloadHash,
          status: "SUCCEEDED",
          formulaCode: input.formulaCode,
          formulaName: input.formulaName,
          correlationId: input.correlationId,
          createdAt: input.authoredAt,
        },
        input.actorRole,
      );
      if (replayed) return replayed;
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
      await input.repository.clearClinicFormulaIntent(intentInput);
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
        await input.repository.clearClinicFormulaIntent(intentInput);
        await input.repository.persistAudit(failureAudit);
      } catch {
        if (await confirmAuthoredWrite(input.repository, staged)) {
          return staged;
        }
        await input.repository.markClinicFormulaOutcomeUnknown(intentInput);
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

function failureFromError(
  input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    actorRole: string;
    correlationId: string;
    releaseId: string;
    auditId: string;
    authoredAt: string;
    formulaCode: string;
  },
  code: Extract<StageClinicAuthoredFormulaResult, { ok: false }>["code"],
  message: string,
  base?: KnowledgeIngestionAuditRecord,
): Extract<StageClinicAuthoredFormulaResult, { ok: false }> {
  return {
    ok: false,
    code,
    message,
    audit: {
      id: input.auditId,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED",
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: base?.datasetId ?? "",
      contentSha256: null,
      rowCount: 0,
      failureCode: code,
      recordedAt: input.authoredAt,
    },
  };
}

export { ambiguousHerbCodes };
