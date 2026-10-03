import type { KnowledgeSourceRecord } from "../domain/knowledge-source-catalog.js";

export interface KnowledgeSourceCatalogRepository {
  listForClinic(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeSourceRecord[]>;
}
