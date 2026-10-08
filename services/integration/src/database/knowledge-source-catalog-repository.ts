import type { KnowledgeSourceRecord } from "../domain/knowledge-source-catalog.js";
import type { KnowledgeSourceCatalogRepository } from "../ports/knowledge-source-catalog-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

interface CatalogRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  knowledge_domain: string;
  source_kind: KnowledgeSourceRecord["sourceKind"];
  title: string;
  publisher: string;
  version: string;
  publication_date: Date | string | null;
  effective_date: Date | string | null;
  expiry_date: Date | string | null;
  applicability: string;
  license_kind: KnowledgeSourceRecord["licenseKind"];
  source_url: string | null;
  archive_reference: string | null;
  chapter: string | null;
  page_or_paragraph: string | null;
  reviewer: string | null;
  reviewed_at?: Date | string | null;
  license_reference?: string | null;
  document_status: KnowledgeSourceRecord["documentStatus"];
  checksum: string | null;
}

function asDateString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function asIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

function mapRow(row: CatalogRow): KnowledgeSourceRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    knowledgeDomain: row.knowledge_domain,
    sourceKind: row.source_kind,
    title: row.title,
    publisher: row.publisher,
    version: row.version,
    publicationDate: asDateString(row.publication_date),
    effectiveDate: asDateString(row.effective_date),
    expiryDate: asIsoString(row.expiry_date),
    applicability: row.applicability,
    licenseKind: row.license_kind,
    sourceUrl: row.source_url,
    archiveReference: row.archive_reference,
    chapter: row.chapter,
    pageOrParagraph: row.page_or_paragraph,
    reviewer: row.reviewer,
    reviewedAt: asIsoString(row.reviewed_at ?? null),
    licenseReference: row.license_reference ?? null,
    documentStatus: row.document_status,
    checksum: row.checksum,
    isPatientRecord: false,
  };
}

export class PostgresKnowledgeSourceCatalogRepository implements KnowledgeSourceCatalogRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async listForClinic(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeSourceRecord[]> {
    const result = await this.sql.query<CatalogRow>(
      `SELECT id, tenant_id, clinic_id, knowledge_domain, source_kind, title,
              publisher, version, publication_date, effective_date, expiry_date,
              applicability, license_kind, source_url, archive_reference,
              chapter, page_or_paragraph, reviewer, reviewed_at, license_reference, document_status, checksum
         FROM knowledge_source_catalog
        WHERE tenant_id = $1 AND clinic_id = $2
        ORDER BY knowledge_domain, title`,
      [scope.tenantId, scope.clinicId],
    );
    return result.rows.map(mapRow);
  }
}
