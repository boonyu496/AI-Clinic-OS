import type { KnowledgeSourceRecord } from "../../domain/knowledge-source-catalog.js";
import type { KnowledgeSourceCatalogRepository } from "../../ports/knowledge-source-catalog-repository.js";

function clone(record: KnowledgeSourceRecord): KnowledgeSourceRecord {
  return { ...record };
}

export class InMemoryKnowledgeSourceCatalogRepository
  implements KnowledgeSourceCatalogRepository
{
  readonly records: KnowledgeSourceRecord[] = [];

  seed(record: KnowledgeSourceRecord): void {
    this.records.push(clone(record));
  }

  async listForClinic(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<KnowledgeSourceRecord[]> {
    return this.records
      .filter(
        (record) =>
          record.tenantId === scope.tenantId &&
          record.clinicId === scope.clinicId,
      )
      .map(clone);
  }
}

export function seededSynthKnowledgeSource(): InMemoryKnowledgeSourceCatalogRepository {
  const repository = new InMemoryKnowledgeSourceCatalogRepository();
  repository.seed({
    id: "src-synth-amox",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    knowledgeDomain: "KB-DRUG-OFFICIAL",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    title: "合成阿莫西林说明书摘要",
    publisher: "AI Clinic OS first-party synthetic leaflet pack",
    version: "aci0128-leaflet-v1",
    publicationDate: "2026-09-08",
    effectiveDate: "2026-09-08",
    expiryDate: null,
    applicability: "合成测试发药核对，不替代法定说明书",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    sourceUrl: null,
    archiveReference: "synth-leaflet-amox-v1",
    chapter: "用法",
    pageOrParagraph: "p.1",
    reviewer: "synthetic-reviewer",
    documentStatus: "PUBLISHED",
    checksum: "sha256:synth-amox-v1",
    isPatientRecord: false,
  });
  return repository;
}
