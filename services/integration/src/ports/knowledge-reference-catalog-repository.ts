import type {
  KnowledgeIngestionAuditRecord,
  KnowledgeReferenceDrugRecord,
  KnowledgeReferenceReleaseRecord,
} from "../domain/knowledge-western-ingestion.js";
import type {
  KnowledgeAcupointRecord,
  KnowledgeClassicTextRecord,
  KnowledgeHerbRecord,
  KnowledgeTcmDiagnosisCodeRecord,
  KnowledgeTcmFormulaRecord,
} from "../domain/knowledge-tcm-ingestion.js";

export interface KnowledgeReferenceCatalogRepository {
  listReleaseContent(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<
    Array<{ tenantId: string; clinicId: string; contentSha256: string }>
  >;
  saveStagedRelease(input: {
    release: KnowledgeReferenceReleaseRecord;
    drugs?: KnowledgeReferenceDrugRecord[];
    herbs?: KnowledgeHerbRecord[];
    formulas?: KnowledgeTcmFormulaRecord[];
    classicTexts?: KnowledgeClassicTextRecord[];
    diagnosisCodes?: KnowledgeTcmDiagnosisCodeRecord[];
    acupoints?: KnowledgeAcupointRecord[];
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
