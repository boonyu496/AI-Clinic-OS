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
import type { KnowledgeReferenceCatalogRepository } from "../../ports/knowledge-reference-catalog-repository.js";

function cloneRelease(
  record: KnowledgeReferenceReleaseRecord,
): KnowledgeReferenceReleaseRecord {
  return { ...record };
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
  failNextDrugId: string | null = null;
  failNextSuccessAudit = false;
  failNextCommitAck = false;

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
  }

  async persistAudit(audit: KnowledgeIngestionAuditRecord): Promise<void> {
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
      .map((row) => ({
        kind: "herb" as const,
        code: row.nedlCode,
        displayName: row.genericName,
        reviewStatus: row.reviewStatus,
      }));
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

  async listDrugs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReferenceDrugRecord[]> {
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
    return this.audits
      .filter(
        (audit) =>
          audit.tenantId === scope.tenantId &&
          audit.clinicId === scope.clinicId,
      )
      .map(cloneAudit);
  }
}
