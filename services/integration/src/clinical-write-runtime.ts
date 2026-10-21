import { LocalDrugCatalogProvider } from "./database/local-drug-catalog-provider.js";
import { PostgresDiagnosisCatalogReleaseRepository } from "./database/diagnosis-catalog-release-repository.js";
import type { DiagnosisCatalogReleaseRepository } from "./ports/diagnosis-catalog-release-repository.js";
import { LocalInventoryStatusProvider } from "./database/local-inventory-status-provider.js";
import { PostgresClinicalDrugErpMappingRepository } from "./database/clinical-drug-erp-mapping-repository.js";
import { PostgresKnowledgeSourceCatalogRepository } from "./database/knowledge-source-catalog-repository.js";
import { PostgresPlatformKnowledgeSourceCatalogRepository } from "./database/platform-knowledge-source-catalog-repository.js";
import { PostgresClinicPlatformSourceAdoptionStore } from "./database/clinic-platform-source-adoption-store.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./database/knowledge-reference-catalog-repository.js";
import { PostgresKnowledgeRetrievalChunkRepository } from "./database/knowledge-retrieval-chunk-repository.js";
import {
  PostgresEncounterNoteRepository,
  type TransactionalSqlExecutor,
} from "./database/encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "./database/prescription-draft-repository.js";
import type { ClinicalDrugErpMappingRepository } from "./ports/clinical-drug-erp-mapping-repository.js";
import type { KnowledgeSourceCatalogRepository } from "./ports/knowledge-source-catalog-repository.js";
import type { PlatformKnowledgeSourceCatalogRepository } from "./ports/platform-knowledge-source-catalog-repository.js";
import type { ClinicPlatformSourceAdoptionStore } from "./ports/clinic-platform-source-adoption-store.js";
import type { KnowledgeReferenceCatalogRepository } from "./ports/knowledge-reference-catalog-repository.js";
import type { KnowledgeRetrievalChunkRepository } from "./ports/knowledge-retrieval-chunk-repository.js";
import type { DrugCatalogReader } from "./ports/drug-catalog-reader.js";
import type { InventoryStatusReader } from "./ports/inventory-status-reader.js";
import type { PrescriptionDraftRepository } from "./ports/prescription-draft-repository.js";

export interface ClinicalWriteRuntime {
  diagnosisCatalogReleaseRepository: DiagnosisCatalogReleaseRepository;
  encounterNoteRepository: PostgresEncounterNoteRepository;
  prescriptionDraftRepository: PrescriptionDraftRepository;
  drugCatalogReader: DrugCatalogReader;
  inventoryStatusReader: InventoryStatusReader;
  clinicalDrugErpMappingRepository: ClinicalDrugErpMappingRepository;
  knowledgeSourceCatalogRepository: KnowledgeSourceCatalogRepository;
  platformKnowledgeSourceCatalogRepository: PlatformKnowledgeSourceCatalogRepository;
  clinicPlatformSourceAdoptionStore: ClinicPlatformSourceAdoptionStore;
  knowledgeReferenceCatalogRepository: KnowledgeReferenceCatalogRepository;
  knowledgeRetrievalChunkRepository: KnowledgeRetrievalChunkRepository;
}

export function resolveClinicalWriteRuntime(input: {
  database?: TransactionalSqlExecutor;
}): ClinicalWriteRuntime | undefined {
  if (!input.database) return undefined;

  return {
    diagnosisCatalogReleaseRepository:
      new PostgresDiagnosisCatalogReleaseRepository(input.database),
    encounterNoteRepository: new PostgresEncounterNoteRepository(
      input.database,
    ),
    prescriptionDraftRepository: new PostgresPrescriptionDraftRepository(
      input.database,
    ),
    drugCatalogReader: new LocalDrugCatalogProvider(input.database),
    inventoryStatusReader: new LocalInventoryStatusProvider(input.database),
    clinicalDrugErpMappingRepository:
      new PostgresClinicalDrugErpMappingRepository(input.database),
    knowledgeSourceCatalogRepository:
      new PostgresKnowledgeSourceCatalogRepository(input.database),
    platformKnowledgeSourceCatalogRepository:
      new PostgresPlatformKnowledgeSourceCatalogRepository(input.database),
    clinicPlatformSourceAdoptionStore:
      new PostgresClinicPlatformSourceAdoptionStore(input.database),
    knowledgeReferenceCatalogRepository:
      new PostgresKnowledgeReferenceCatalogRepository(input.database),
    knowledgeRetrievalChunkRepository:
      new PostgresKnowledgeRetrievalChunkRepository(input.database),
  };
}
