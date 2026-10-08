import {
  hasIndependentDrugInstructionReview,
  hasValidKnowledgeReleaseSource,
  canUseDrugInstructionSource,
  drugInstructionMatchesSource,
} from "../../domain/knowledge-provenance.js";
import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  KnowledgeWriteOutcomeUnknownError,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeReferenceDrugRecord,
  type KnowledgeReferenceReleaseRecord,
} from "../../domain/knowledge-western-ingestion.js";
import type {
  KnowledgeAcupointRecord,
  KnowledgeClassicTextRecord,
  KnowledgeHerbRecord,
  KnowledgeTcmDiagnosisCodeRecord,
  KnowledgeTcmFormulaRecord,
} from "../../domain/knowledge-tcm-ingestion.js";
import type {
  KnowledgeReviewIdentityRow,
  KnowledgeReviewReleaseRecord,
  KnowledgeReviewStatus,
} from "../../domain/knowledge-review.js";
import {
  clinicAllowsAuthoredFormula,
  clinicFormulaReceiptAsPendingWrite,
  ambiguousHerbCodes,
  officialHerbIdentityCode,
  resolveClinicFormulaIntentRegistration,
  KnowledgeClinicFormulaGuardError,
  KnowledgeClinicFormulaIdempotencyConflictError,
  KnowledgeClinicFormulaWritePendingError,
  type ClinicFormulaOperationReceipt,
  type ClinicFormulaWriteIntent,
} from "../../domain/knowledge-clinic-formula.js";
import type {
  KnowledgeReferenceCatalogRepository,
  RegisterClinicFormulaIntentInput,
  SaveClinicAuthoredFormulaInput,
} from "../../ports/knowledge-reference-catalog-repository.js";
import type { StructuredDrugInstruction } from "../../domain/knowledge-drug-instruction.js";
import { AppError } from "../../errors.js";

function cloneRelease(
  record: KnowledgeReferenceReleaseRecord,
): KnowledgeReferenceReleaseRecord {
  return {
    ...record,
    sourceProvenance: record.sourceProvenance
      ? structuredClone(record.sourceProvenance)
      : null,
  };
}

function cloneDrug(
  record: KnowledgeReferenceDrugRecord,
): KnowledgeReferenceDrugRecord {
  return {
    ...record,
    aliases: record.aliases ? [...record.aliases] : null,
  };
}

function cloneAudit(
  record: KnowledgeIngestionAuditRecord,
): KnowledgeIngestionAuditRecord {
  return { ...record };
}

function toReviewRelease(
  record: KnowledgeReferenceReleaseRecord,
): KnowledgeReviewReleaseRecord {
  return {
    id: record.id,
    tenantId: record.tenantId,
    clinicId: record.clinicId,
    datasetId: record.datasetId,
    sourceKind: record.sourceKind,
    title: record.title,
    publisher: record.publisher,
    versionLabel: record.versionLabel,
    licenseKind: record.licenseKind,
    contentSha256: record.contentSha256,
    sourceProvenance: record.sourceProvenance
      ? structuredClone(record.sourceProvenance)
      : null,
    sourceUrl: record.sourceUrl,
    sourceRevision: record.sourceRevision,
    rowCount: record.rowCount,
    status: record.status,
    reviewStatus: record.reviewStatus,
    importedBy: record.importedBy,
    importedAt: record.importedAt,
    reviewedBy: record.reviewedBy ?? null,
    reviewedAt: record.reviewedAt ?? null,
    isPatientRecord: false,
  };
}

function inIdentityScope(
  row: {
    releaseId: string;
    tenantId: string;
    clinicId: string;
    reviewStatus: string;
  },
  scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
    reviewStatus?: KnowledgeReviewStatus;
  },
): boolean {
  return (
    row.releaseId === scope.releaseId &&
    row.tenantId === scope.tenantId &&
    row.clinicId === scope.clinicId &&
    (!scope.reviewStatus || row.reviewStatus === scope.reviewStatus)
  );
}

export class InMemoryKnowledgeReferenceCatalogRepository implements KnowledgeReferenceCatalogRepository {
  readonly releases: KnowledgeReferenceReleaseRecord[] = [];
  readonly drugs: KnowledgeReferenceDrugRecord[] = [];
  readonly herbs: KnowledgeHerbRecord[] = [];
  readonly formulas: KnowledgeTcmFormulaRecord[] = [];
  readonly classicTexts: KnowledgeClassicTextRecord[] = [];
  readonly diagnosisCodes: KnowledgeTcmDiagnosisCodeRecord[] = [];
  readonly acupoints: KnowledgeAcupointRecord[] = [];
  readonly audits: KnowledgeIngestionAuditRecord[] = [];
  readonly clinicFormulaReceipts: ClinicFormulaOperationReceipt[] = [];
  readonly clinicFormulaIntents: ClinicFormulaWriteIntent[] = [];
  readonly drugInstructions: StructuredDrugInstruction[] = [];
  failNextDrugId: string | null = null;
  failNextSuccessAudit = false;
  failNextCommitAck = false;
  failNextStagedCommitAck = false;
  failNextUnpersistedCommitAck = false;
  failNextPersistAudit = false;
  failNextConfirmRead = false;
  beforeClinicFormulaCommit?: () => Promise<void> | void;

  async listReleaseContent(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{ tenantId: string; clinicId: string; contentSha256: string }>
  > {
    return this.releases
      .filter(
        (release) =>
          release.tenantId === scope.tenantId &&
          release.clinicId === scope.clinicId,
      )
      .map((release) => ({
        tenantId: release.tenantId,
        clinicId: release.clinicId,
        contentSha256: release.contentSha256,
      }));
  }

  async saveStagedRelease(input: {
    release: KnowledgeReferenceReleaseRecord;
    drugs?: KnowledgeReferenceDrugRecord[];
    herbs?: KnowledgeHerbRecord[];
    formulas?: KnowledgeTcmFormulaRecord[];
    classicTexts?: KnowledgeClassicTextRecord[];
    diagnosisCodes?: KnowledgeTcmDiagnosisCodeRecord[];
    acupoints?: KnowledgeAcupointRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    const drugs = input.drugs ?? [];
    const herbs = input.herbs ?? [];
    const formulas = input.formulas ?? [];
    const classicTexts = input.classicTexts ?? [];
    const diagnosisCodes = input.diagnosisCodes ?? [];
    const acupoints = input.acupoints ?? [];
    const duplicate = this.releases.some(
      (release) =>
        release.tenantId === input.release.tenantId &&
        release.clinicId === input.release.clinicId &&
        release.contentSha256 === input.release.contentSha256,
    );
    if (duplicate) {
      throw new KnowledgeContentHashConflictError();
    }
    if (this.releases.some((release) => release.id === input.release.id)) {
      throw new KnowledgeIdentityConflictError(
        "唯一约束冲突: knowledge_ingestion_release_pkey",
      );
    }
    if (
      drugs.some((drug) =>
        this.drugs.some((existing) => existing.id === drug.id),
      ) ||
      herbs.some(
        (herb) =>
          this.herbs.some((existing) => existing.id === herb.id) ||
          this.drugs.some((existing) => existing.id === herb.id),
      )
    ) {
      throw new KnowledgeIdentityConflictError(
        "唯一约束冲突: knowledge_reference_drug_pkey",
      );
    }

    const releaseSnapshot = this.releases.map(cloneRelease);
    const drugSnapshot = this.drugs.map(cloneDrug);
    const herbSnapshot = this.herbs.map((row) => ({ ...row }));
    const formulaSnapshot = this.formulas.map((row) => ({ ...row }));
    const classicSnapshot = this.classicTexts.map((row) => ({ ...row }));
    const diagnosisSnapshot = this.diagnosisCodes.map((row) => ({ ...row }));
    const acupointSnapshot = this.acupoints.map((row) => ({ ...row }));
    const auditSnapshot = this.audits.map(cloneAudit);
    try {
      if (this.failNextUnpersistedCommitAck) {
        this.failNextUnpersistedCommitAck = false;
        throw new KnowledgeWriteOutcomeUnknownError();
      }
      this.releases.push(cloneRelease(input.release));
      for (const drug of drugs) {
        if (this.failNextDrugId && drug.id === this.failNextDrugId) {
          this.failNextDrugId = null;
          throw new KnowledgeImportPersistError(
            "synthetic mid-drug persist failure",
          );
        }
        this.drugs.push(cloneDrug(drug));
      }
      this.herbs.push(...herbs.map((row) => ({ ...row })));
      this.formulas.push(...formulas.map((row) => ({ ...row })));
      this.classicTexts.push(...classicTexts.map((row) => ({ ...row })));
      this.diagnosisCodes.push(...diagnosisCodes.map((row) => ({ ...row })));
      this.acupoints.push(...acupoints.map((row) => ({ ...row })));
      if (this.failNextSuccessAudit) {
        this.failNextSuccessAudit = false;
        throw new KnowledgeImportPersistError(
          "synthetic success-audit persist failure",
        );
      }
      this.audits.push(cloneAudit(input.audit));
    } catch (error) {
      this.releases.splice(0, this.releases.length, ...releaseSnapshot);
      this.drugs.splice(0, this.drugs.length, ...drugSnapshot);
      this.herbs.splice(0, this.herbs.length, ...herbSnapshot);
      this.formulas.splice(0, this.formulas.length, ...formulaSnapshot);
      this.classicTexts.splice(0, this.classicTexts.length, ...classicSnapshot);
      this.diagnosisCodes.splice(
        0,
        this.diagnosisCodes.length,
        ...diagnosisSnapshot,
      );
      this.acupoints.splice(0, this.acupoints.length, ...acupointSnapshot);
      this.audits.splice(0, this.audits.length, ...auditSnapshot);
      throw error;
    }
    if (this.failNextStagedCommitAck) {
      this.failNextStagedCommitAck = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
  }

  async persistAudit(audit: KnowledgeIngestionAuditRecord): Promise<void> {
    if (this.failNextPersistAudit) {
      this.failNextPersistAudit = false;
      throw new KnowledgeImportPersistError(
        "synthetic failure-audit persist failure",
      );
    }
    if (this.audits.some((existing) => existing.id === audit.id)) {
      throw new KnowledgeIdentityConflictError(
        "唯一约束冲突: knowledge_ingestion_audit_pkey",
      );
    }
    this.audits.push(cloneAudit(audit));
  }

  async listReleases(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeReviewReleaseRecord[]> {
    return this.releases
      .filter(
        (release) =>
          release.tenantId === scope.tenantId &&
          release.clinicId === scope.clinicId,
      )
      .map(toReviewRelease);
  }

  async getRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReviewReleaseRecord | null> {
    if (this.failNextConfirmRead) {
      this.failNextConfirmRead = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
    const match = this.releases.find(
      (release) =>
        release.id === scope.releaseId &&
        release.tenantId === scope.tenantId &&
        release.clinicId === scope.clinicId,
    );
    return match ? toReviewRelease(match) : null;
  }

  async listIdentityRows(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
    reviewStatus?: KnowledgeReviewStatus;
  }): Promise<KnowledgeReviewIdentityRow[]> {
    const drugs = this.drugs
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => ({
        kind: "drug" as const,
        code: row.nedlCode ?? row.id,
        displayName: row.genericName,
        reviewStatus: row.reviewStatus,
      }));
    const herbs = this.herbs
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => {
        const officialCode = officialHerbIdentityCode(row.nedlCode);
        const release = this.releases.find(
          (candidate) => candidate.id === row.releaseId,
        );
        return {
          kind: "herb" as const,
          code: officialCode ?? "",
          displayName: row.genericName,
          reviewStatus: row.reviewStatus,
          id: row.id,
          releaseId: row.releaseId,
          officialCode,
          sourceVersionLabel: release?.versionLabel ?? "",
        };
      });
    const formulas = this.formulas
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => ({
        kind: "formula" as const,
        code: row.aliases[0] ?? row.formulaCode,
        displayName: row.formulaName,
        reviewStatus: row.reviewStatus,
      }));
    const classics = this.classicTexts
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => ({
        kind: "classic" as const,
        code: row.textCode,
        displayName: row.bookTitle,
        reviewStatus: row.reviewStatus,
      }));
    const diagnoses = this.diagnosisCodes
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => ({
        kind: "diagnosis" as const,
        code: row.code,
        displayName: row.display,
        reviewStatus: row.reviewStatus,
      }));
    const points = this.acupoints
      .filter((row) => inIdentityScope(row, scope))
      .map((row) => ({
        kind: "acupoint" as const,
        code: row.code,
        displayName: row.chineseName,
        reviewStatus: row.reviewStatus,
      }));
    return [
      ...drugs,
      ...herbs,
      ...formulas,
      ...classics,
      ...diagnoses,
      ...points,
    ];
  }

  async listActiveDatasets(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{
      tenantId: string;
      clinicId: string;
      datasetId: string;
      status: string;
    }>
  > {
    return this.releases
      .filter(
        (release) =>
          release.tenantId === scope.tenantId &&
          release.clinicId === scope.clinicId &&
          release.status === "ACTIVE",
      )
      .map((release) => ({
        tenantId: release.tenantId,
        clinicId: release.clinicId,
        datasetId: release.datasetId,
        status: release.status,
      }));
  }

  async saveReviewedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await this.beforeClinicFormulaCommit?.();
    const index = this.releases.findIndex(
      (release) =>
        release.id === input.release.id &&
        release.tenantId === input.release.tenantId &&
        release.clinicId === input.release.clinicId,
    );
    if (index < 0) {
      throw new KnowledgeIdentityConflictError("审核批次不存在。");
    }
    if (this.failNextSuccessAudit) {
      this.failNextSuccessAudit = false;
      throw new KnowledgeImportPersistError(
        "synthetic review-audit persist failure",
      );
    }
    this.releases[index] = {
      ...this.releases[index]!,
      reviewStatus: input.release.reviewStatus,
      reviewedBy: input.release.reviewedBy,
      reviewedAt: input.release.reviewedAt,
      status: input.release.status,
    };
    const nextStatus = input.release.reviewStatus;
    for (const row of this.drugs) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    for (const row of this.herbs) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    for (const row of this.formulas) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    for (const row of this.classicTexts) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    for (const row of this.diagnosisCodes) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    for (const row of this.acupoints) {
      if (row.releaseId === input.release.id) row.reviewStatus = nextStatus;
    }
    this.audits.push(cloneAudit(input.audit));
    if (this.failNextCommitAck) {
      this.failNextCommitAck = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
  }

  async savePublishedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await this.beforeClinicFormulaCommit?.();
    const index = this.releases.findIndex(
      (release) =>
        release.id === input.release.id &&
        release.tenantId === input.release.tenantId &&
        release.clinicId === input.release.clinicId,
    );
    if (index < 0) {
      throw new KnowledgeIdentityConflictError("发布批次不存在。");
    }
    if (this.failNextSuccessAudit) {
      this.failNextSuccessAudit = false;
      throw new KnowledgeImportPersistError(
        "synthetic publish-audit persist failure",
      );
    }
    this.releases[index] = {
      ...this.releases[index]!,
      status: input.release.status,
      reviewStatus: input.release.reviewStatus,
    };
    this.audits.push(cloneAudit(input.audit));
    if (this.failNextCommitAck) {
      this.failNextCommitAck = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
  }

  async saveRevokedRelease(input: {
    release: KnowledgeReviewReleaseRecord;
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    await this.beforeClinicFormulaCommit?.();
    const index = this.releases.findIndex(
      (release) =>
        release.id === input.release.id &&
        release.tenantId === input.release.tenantId &&
        release.clinicId === input.release.clinicId,
    );
    if (index < 0) {
      throw new KnowledgeIdentityConflictError("撤回批次不存在。");
    }
    if (this.releases[index]?.status !== "ACTIVE") {
      throw new KnowledgeIdentityConflictError("只有 ACTIVE 批次可以撤回。");
    }
    if (this.failNextSuccessAudit) {
      this.failNextSuccessAudit = false;
      throw new KnowledgeImportPersistError(
        "synthetic revoke-audit persist failure",
      );
    }
    this.releases[index] = {
      ...this.releases[index]!,
      status: "REVOKED",
      reviewStatus: input.release.reviewStatus,
    };
    this.audits.push(cloneAudit(input.audit));
    if (this.failNextCommitAck) {
      this.failNextCommitAck = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
  }

  async listDrugs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReferenceDrugRecord[]> {
    if (this.failNextConfirmRead) {
      this.failNextConfirmRead = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
    return this.drugs
      .filter(
        (drug) =>
          drug.tenantId === scope.tenantId &&
          drug.clinicId === scope.clinicId &&
          drug.releaseId === scope.releaseId,
      )
      .map(cloneDrug);
  }

  async listAudits(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeIngestionAuditRecord[]> {
    if (this.failNextConfirmRead) {
      this.failNextConfirmRead = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
    return this.audits
      .filter(
        (audit) =>
          audit.tenantId === scope.tenantId &&
          audit.clinicId === scope.clinicId,
      )
      .map(cloneAudit);
  }

  async listFormulas(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeTcmFormulaRecord[]> {
    return this.formulas
      .filter(
        (row) =>
          row.tenantId === scope.tenantId &&
          row.clinicId === scope.clinicId &&
          row.releaseId === scope.releaseId,
      )
      .map((row) => ({ ...row, composition: [...row.composition] }));
  }

  async listHerbs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeHerbRecord[]> {
    return this.herbs
      .filter(
        (row) =>
          row.tenantId === scope.tenantId &&
          row.clinicId === scope.clinicId &&
          row.releaseId === scope.releaseId,
      )
      .map((row) => ({ ...row }));
  }

  async findClinicFormulaPendingWrite(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<ClinicFormulaWriteIntent | null> {
    const intent = this.clinicFormulaIntents.find(
      (row) =>
        row.tenantId === scope.tenantId && row.clinicId === scope.clinicId,
    );
    if (intent) return intent;
    const unknown = [...this.clinicFormulaReceipts]
      .reverse()
      .find(
        (row) =>
          row.tenantId === scope.tenantId &&
          row.clinicId === scope.clinicId &&
          row.status === "OUTCOME_UNKNOWN",
      );
    return unknown ? clinicFormulaReceiptAsPendingWrite(unknown) : null;
  }

  async findOwnClinicFormulaLatestReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
  }): Promise<ClinicFormulaOperationReceipt | null> {
    return (
      [...this.clinicFormulaReceipts]
        .reverse()
        .find(
          (row) =>
            row.tenantId === input.tenantId &&
            row.clinicId === input.clinicId &&
            row.actorId === input.actorId,
        ) ?? null
    );
  }

  async findClinicFormulaReceipt(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<ClinicFormulaOperationReceipt | null> {
    return (
      this.clinicFormulaReceipts.find(
        (row) =>
          row.tenantId === input.tenantId &&
          row.clinicId === input.clinicId &&
          row.actorId === input.actorId &&
          row.auditId === input.auditId,
      ) ?? null
    );
  }

  async registerClinicFormulaIntent(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<
    | { kind: "proceed" }
    | { kind: "replay"; receipt: ClinicFormulaOperationReceipt }
    | { kind: "unknown"; receipt: ClinicFormulaOperationReceipt }
  > {
    const intent = this.clinicFormulaIntents.find(
      (row) =>
        row.tenantId === input.tenantId && row.clinicId === input.clinicId,
    );
    const unresolvedReceipt = this.clinicFormulaReceipts.find(
      (row) =>
        row.tenantId === input.tenantId &&
        row.clinicId === input.clinicId &&
        row.status === "OUTCOME_UNKNOWN",
    );
    const receipt = await this.findClinicFormulaReceipt(input);
    const resolved = resolveClinicFormulaIntentRegistration({
      auditId: input.auditId,
      releaseId: input.releaseId,
      payloadHash: input.payloadHash,
      formulaName: input.formulaName,
      pending: intent ?? unresolvedReceipt ?? null,
      receipt,
    });
    if (resolved.kind !== "proceed") return resolved;
    this.clinicFormulaIntents.push({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      actorId: input.actorId,
      auditId: input.auditId,
      releaseId: input.releaseId,
      payloadHash: input.payloadHash,
      status: "IN_PROGRESS",
      formulaCode: input.formulaCode,
      correlationId: input.correlationId,
      createdAt: input.recordedAt,
      updatedAt: input.recordedAt,
    });
    return { kind: "proceed" };
  }

  async saveClinicAuthoredFormula(
    input: SaveClinicAuthoredFormulaInput,
  ): Promise<{ replayed: boolean }> {
    await this.beforeClinicFormulaCommit?.();
    const existing = await this.findClinicFormulaReceipt({
      tenantId: input.release.tenantId,
      clinicId: input.release.clinicId,
      actorId: input.actorId,
      auditId: input.audit.id,
    });
    if (existing?.status === "SUCCEEDED") {
      if (
        existing.releaseId !== input.release.id ||
        existing.payloadHash !== input.payloadHash
      ) {
        throw new KnowledgeClinicFormulaIdempotencyConflictError();
      }
      return { replayed: true };
    }
    const profile = await input.readMedicineType();
    if (
      !clinicAllowsAuthoredFormula({
        configured: Boolean(profile?.configured),
        medicineType: profile?.medicineType ?? null,
      })
    ) {
      throw new KnowledgeClinicFormulaGuardError(
        "KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED",
        "仅已配置中医或中西医结合的诊所可以录入自有方剂，未配置或西医诊所不得猜测中医。",
      );
    }
    const liveIdentities = this.herbs.flatMap((herb) => {
      if (
        herb.tenantId !== input.release.tenantId ||
        herb.clinicId !== input.release.clinicId
      ) {
        return [];
      }
      const release = this.releases.find(
        (row) =>
          row.id === herb.releaseId &&
          row.tenantId === herb.tenantId &&
          row.clinicId === herb.clinicId,
      );
      const code = officialHerbIdentityCode(herb.nedlCode);
      if (
        !release ||
        !code ||
        herb.drugType !== "TCM_HERB" ||
        herb.reviewStatus !== "APPROVED" ||
        release.status !== "ACTIVE" ||
        release.reviewStatus !== "APPROVED"
      ) {
        return [];
      }
      return [
        {
          code,
          displayName: herb.genericName,
          sourceReleaseId: herb.releaseId,
          sourceRowId: herb.id,
          sourceVersionLabel: release.versionLabel,
        },
      ];
    });
    const ambiguous = ambiguousHerbCodes(liveIdentities);
    for (const source of input.herbSources) {
      if (ambiguous.has(source.code)) {
        throw new KnowledgeClinicFormulaGuardError(
          "KNOWLEDGE_AMBIGUOUS_IDENTITY",
          `饮片编码 ${source.code} 指向多条不等价已发布身份，必须先消除编码歧义。`,
        );
      }
      const herb = this.herbs.find(
        (row) =>
          row.id === source.sourceRowId &&
          row.releaseId === source.sourceReleaseId &&
          row.tenantId === input.release.tenantId &&
          row.clinicId === input.release.clinicId,
      );
      const release = this.releases.find(
        (row) =>
          row.id === source.sourceReleaseId &&
          row.tenantId === input.release.tenantId &&
          row.clinicId === input.release.clinicId,
      );
      const officialCode = officialHerbIdentityCode(herb?.nedlCode);
      if (
        !herb ||
        !release ||
        herb.drugType !== "TCM_HERB" ||
        herb.reviewStatus !== "APPROVED" ||
        release.status !== "ACTIVE" ||
        release.reviewStatus !== "APPROVED" ||
        officialCode !== source.code ||
        release.versionLabel !== source.sourceVersionLabel
      ) {
        throw new KnowledgeClinicFormulaGuardError(
          "KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED",
          `组成引用了本诊所未发布、未审核或空正式编码的饮片 ${source.code}。`,
        );
      }
    }
    await this.saveStagedRelease({
      release: input.release,
      formulas: [input.formula],
      audit: input.audit,
    });
    this.clinicFormulaReceipts.push({
      tenantId: input.release.tenantId,
      clinicId: input.release.clinicId,
      actorId: input.actorId,
      auditId: input.audit.id,
      releaseId: input.release.id,
      payloadHash: input.payloadHash,
      status: "SUCCEEDED",
      formulaCode: input.formula.formulaCode,
      formulaName: input.formula.formulaName,
      correlationId: input.audit.correlationId,
      createdAt: input.audit.recordedAt,
    });
    await this.clearClinicFormulaIntent({
      tenantId: input.release.tenantId,
      clinicId: input.release.clinicId,
      actorId: input.actorId,
      auditId: input.audit.id,
    });
    if (this.failNextCommitAck) {
      this.failNextCommitAck = false;
      throw new KnowledgeWriteOutcomeUnknownError();
    }
    return { replayed: false };
  }

  async markClinicFormulaOutcomeUnknown(
    input: RegisterClinicFormulaIntentInput,
  ): Promise<void> {
    const intent = await this.findClinicFormulaPendingWrite(input);
    if (intent && intent.auditId === input.auditId) {
      intent.status = "OUTCOME_UNKNOWN";
      intent.updatedAt = input.recordedAt;
    }
    if (!(await this.findClinicFormulaReceipt(input))) {
      this.clinicFormulaReceipts.push({
        tenantId: input.tenantId,
        clinicId: input.clinicId,
        actorId: input.actorId,
        auditId: input.auditId,
        releaseId: input.releaseId,
        payloadHash: input.payloadHash,
        status: "OUTCOME_UNKNOWN",
        formulaCode: input.formulaCode,
        formulaName: input.formulaName,
        correlationId: input.correlationId,
        createdAt: input.recordedAt,
      });
    }
  }

  async confirmClinicFormulaAbsent(
    input: RegisterClinicFormulaIntentInput & { actorRole: string },
  ): Promise<ClinicFormulaOperationReceipt> {
    const pending = await this.findClinicFormulaPendingWrite(input);
    if (pending && pending.actorId !== input.actorId) {
      throw new KnowledgeClinicFormulaWritePendingError(
        "本诊所尚有未核实的自有方剂写入，不能换新操作键。",
        pending,
      );
    }
    if (
      pending &&
      (pending.auditId !== input.auditId ||
        pending.releaseId !== input.releaseId ||
        pending.payloadHash !== input.payloadHash)
    ) {
      throw new KnowledgeClinicFormulaIdempotencyConflictError();
    }
    const existing = await this.findClinicFormulaReceipt(input);
    if (existing) {
      if (
        existing.releaseId !== input.releaseId ||
        existing.payloadHash !== input.payloadHash
      ) {
        throw new KnowledgeClinicFormulaIdempotencyConflictError();
      }
      if (existing.status === "SUCCEEDED") {
        throw new KnowledgeClinicFormulaGuardError(
          "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT",
          "原操作已成功落库，不能对账为未见提交。",
        );
      }
      if (existing.status === "CONFIRMED_ABSENT") {
        return existing;
      }
    }
    const release = await this.getRelease({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      releaseId: input.releaseId,
    });
    const successAudit = this.audits.find(
      (row) =>
        row.id === input.auditId &&
        row.eventType === "KNOWLEDGE_CLINIC_FORMULA_AUTHORED" &&
        row.failureCode === null,
    );
    if (release || successAudit) {
      throw new KnowledgeClinicFormulaGuardError(
        "KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT",
        "原操作已留下批次或成功审计，不能对账为未见提交。",
      );
    }
    const receipt: ClinicFormulaOperationReceipt = {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      actorId: input.actorId,
      auditId: input.auditId,
      releaseId: input.releaseId,
      payloadHash: input.payloadHash,
      status: "CONFIRMED_ABSENT",
      formulaCode: input.formulaCode,
      formulaName: input.formulaName,
      correlationId: input.correlationId,
      createdAt: input.recordedAt,
    };
    const index = this.clinicFormulaReceipts.findIndex(
      (row) =>
        row.tenantId === input.tenantId &&
        row.clinicId === input.clinicId &&
        row.actorId === input.actorId &&
        row.auditId === input.auditId,
    );
    if (index >= 0) this.clinicFormulaReceipts[index] = receipt;
    else this.clinicFormulaReceipts.push(receipt);
    await this.clearClinicFormulaIntent(input);
    this.audits.push({
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      eventType: "KNOWLEDGE_CLINIC_FORMULA_RECONCILED",
      releaseId: input.releaseId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      datasetId: "",
      contentSha256: input.payloadHash,
      rowCount: 0,
      failureCode: null,
      recordedAt: input.recordedAt,
    });
    return receipt;
  }

  async clearClinicFormulaIntent(scope: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    auditId: string;
  }): Promise<void> {
    const index = this.clinicFormulaIntents.findIndex(
      (row) =>
        row.tenantId === scope.tenantId &&
        row.clinicId === scope.clinicId &&
        row.actorId === scope.actorId &&
        row.auditId === scope.auditId,
    );
    if (index >= 0) {
      this.clinicFormulaIntents.splice(index, 1);
    }
  }

  async saveDrugInstructions(input: {
    releaseId: string;
    tenantId: string;
    clinicId: string;
    instructions: readonly StructuredDrugInstruction[];
    audit?: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
    const release = await this.getRelease(input);
    if (
      !release ||
      release.status !== "STAGED" ||
      release.reviewStatus !== "DRAFT"
    )
      throw new AppError(
        409,
        "KNOWLEDGE_RELEASE_NOT_STAGED",
        "只能向草稿批次导入说明书。",
      );
    if (!canUseDrugInstructionSource(release))
      throw new AppError(
        409,
        "KNOWLEDGE_SOURCE_PROVENANCE_INVALID",
        "缺少说明书原件/许可/产品映射。",
      );
    if (release.licenseKind !== "SYNTHETIC_TEST_ONLY" && !input.audit)
      throw new AppError(
        503,
        "KNOWLEDGE_REVIEW_AUDIT_FAILED",
        "许可说明书写入必须同事务审计。",
      );
    const drugs = await this.listDrugs(input);
    for (const item of input.instructions) {
      if (
        item.tenantId !== input.tenantId ||
        item.clinicId !== input.clinicId ||
        item.releaseId !== input.releaseId ||
        item.reviewStatus !== "DRAFT" ||
        !drugInstructionMatchesSource(item, release, drugs)
      )
        throw new AppError(
          409,
          "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
          "说明书原件与明确产品必须一致。",
        );
      if (
        this.drugInstructions.some(
          (row) =>
            row.tenantId === input.tenantId &&
            row.clinicId === input.clinicId &&
            row.releaseId === input.releaseId &&
            row.drugCode === item.drugCode &&
            row.reviewStatus !== "DRAFT",
        )
      )
        throw new AppError(
          409,
          "KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT",
          "已审核说明书不得覆盖。",
        );
    }
    if (input.audit) {
      await this.persistAudit(input.audit);
    }
    for (const item of input.instructions) {
      const idx = this.drugInstructions.findIndex(
        (d) =>
          d.tenantId === input.tenantId &&
          d.clinicId === input.clinicId &&
          d.releaseId === input.releaseId &&
          d.drugCode === item.drugCode,
      );
      if (idx >= 0) {
        this.drugInstructions[idx] = { ...item };
      } else {
        this.drugInstructions.push({ ...item });
      }
    }
  }

  async findActiveDrugInstruction(scope: {
    tenantId: string;
    clinicId: string;
    drugCode: string;
  }): Promise<StructuredDrugInstruction | null> {
    const activeReleases = this.releases.filter(
      (r) =>
        r.tenantId === scope.tenantId &&
        r.clinicId === scope.clinicId &&
        r.status === "ACTIVE" &&
        r.reviewStatus === "APPROVED" &&
        hasValidKnowledgeReleaseSource(toReviewRelease(r), new Date(), true),
    );
    const activeReleaseIds = new Set(activeReleases.map((r) => r.id));

    const item = this.drugInstructions.find(
      (d) =>
        d.tenantId === scope.tenantId &&
        d.clinicId === scope.clinicId &&
        d.drugCode === scope.drugCode &&
        d.reviewStatus === "APPROVED" &&
        activeReleaseIds.has(d.releaseId),
    );
    if (!item) return null;
    const release = activeReleases.find((row) => row.id === item.releaseId)!;
    return hasIndependentDrugInstructionReview(
      item,
      toReviewRelease(release),
    ) &&
      drugInstructionMatchesSource(
        item,
        toReviewRelease(release),
        await this.listDrugs({ ...scope, releaseId: item.releaseId }),
      )
      ? { ...item }
      : null;
  }

  async listDrugInstructionsByRelease(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<StructuredDrugInstruction[]> {
    return this.drugInstructions
      .filter(
        (d) =>
          d.tenantId === scope.tenantId &&
          d.clinicId === scope.clinicId &&
          d.releaseId === scope.releaseId,
      )
      .map((d) => ({ ...d }));
  }

  async reviewDrugInstruction(input: {
    instructionId: string;
    releaseId: string;
    tenantId: string;
    clinicId: string;
    reviewStatus: "APPROVED" | "REJECTED";
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<StructuredDrugInstruction> {
    const item = this.drugInstructions.find(
      (d) =>
        d.id === input.instructionId &&
        d.tenantId === input.tenantId &&
        d.clinicId === input.clinicId &&
        d.releaseId === input.releaseId,
    );
    if (!item) {
      throw new AppError(
        404,
        "DRUG_INSTRUCTION_NOT_FOUND",
        "未找到指定西药说明书。",
      );
    }
    if (item.reviewStatus !== "DRAFT") {
      throw new AppError(
        409,
        "KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT",
        "只有草稿状态的西药说明书才能进行审核。",
      );
    }
    const release = await this.getRelease(input);
    if (
      !release ||
      release.status !== "STAGED" ||
      release.reviewStatus !== "DRAFT"
    )
      throw new AppError(
        409,
        "KNOWLEDGE_RELEASE_NOT_STAGED",
        "只能审核草稿批次的说明书。",
      );
    if (
      input.reviewStatus === "APPROVED" &&
      !drugInstructionMatchesSource(item, release, await this.listDrugs(input))
    )
      throw new AppError(
        409,
        "KNOWLEDGE_INSTRUCTION_SOURCE_MISMATCH",
        "未验证说明书来源与产品，不得审核升格。",
      );
    if (
      release.licenseKind !== "SYNTHETIC_TEST_ONLY" &&
      (!item.importedBy || item.importedBy === input.audit.actorId)
    )
      throw new AppError(
        403,
        "KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN",
        "说明书导入者不得自审，旧行须补合法后继。",
      );
    await this.persistAudit(input.audit);
    item.reviewStatus = input.reviewStatus;
    item.reviewedBy = input.audit.actorId;
    item.reviewedAt = input.audit.recordedAt;
    return { ...item };
  }
}
