import type {
  KnowledgeIngestionAuditRecord,
  KnowledgeReferenceDrugRecord,
  KnowledgeReferenceReleaseRecord,
} from "../domain/knowledge-western-ingestion.js";

export interface KnowledgeReferenceCatalogRepository {
  listReleaseContent(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{ tenantId: string; clinicId: string; contentSha256: string }>
  >;
  saveStagedRelease(input: {
    release: KnowledgeReferenceReleaseRecord;
    drugs: KnowledgeReferenceDrugRecord[];
    audit: KnowledgeIngestionAuditRecord;
  }): Promise<void>;
  persistAudit(audit: KnowledgeIngestionAuditRecord): Promise<void>;
  listDrugs(scope: {
    tenantId: string;
    clinicId: string;
    releaseId: string;
  }): Promise<KnowledgeReferenceDrugRecord[]>;
  listAudits(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeIngestionAuditRecord[]>;
}
