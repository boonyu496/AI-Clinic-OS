import {
  KnowledgeContentHashConflictError,
  KnowledgeIdentityConflictError,
  KnowledgeImportPersistError,
  type KnowledgeIngestionAuditRecord,
  type KnowledgeReferenceDrugRecord,
  type KnowledgeReferenceReleaseRecord,
} from "../../domain/knowledge-western-ingestion.js";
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
    drugs: KnowledgeReferenceDrugRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void> {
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
      input.drugs.some((drug) =>
        this.drugs.some((existing) => existing.id === drug.id),
      )
    ) {
      throw new KnowledgeIdentityConflictError(
        "唯一约束冲突: knowledge_reference_drug_pkey",
      );
    }

    const releaseSnapshot = this.releases.map(cloneRelease);
    const drugSnapshot = this.drugs.map(cloneDrug);
    const auditSnapshot = this.audits.map(cloneAudit);
    try {
      this.releases.push(cloneRelease(input.release));
      for (const drug of input.drugs) {
        if (this.failNextDrugId && drug.id === this.failNextDrugId) {
          this.failNextDrugId = null;
          throw new KnowledgeImportPersistError(
            "synthetic mid-drug persist failure",
          );
        }
        this.drugs.push(cloneDrug(drug));
      }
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
