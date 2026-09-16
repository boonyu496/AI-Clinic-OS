import type {
  KnowledgeIngestionAuditRecord,
  KnowledgeReferenceDrugRecord,
  KnowledgeReferenceReleaseRecord,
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
    this.releases.push(cloneRelease(input.release));
    this.drugs.push(...input.drugs.map(cloneDrug));
    this.audits.push(cloneAudit(input.audit));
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
