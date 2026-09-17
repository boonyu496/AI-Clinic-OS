import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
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
