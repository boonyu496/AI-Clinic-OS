import { LocalDrugCatalogProvider } from "./database/local-drug-catalog-provider.js";
import { LocalInventoryStatusProvider } from "./database/local-inventory-status-provider.js";
import { PostgresClinicalDrugErpMappingRepository } from "./database/clinical-drug-erp-mapping-repository.js";
import { PostgresKnowledgeSourceCatalogRepository } from "./database/knowledge-source-catalog-repository.js";
import { PostgresDiagnosisCodeCatalogRepository } from "./database/diagnosis-code-catalog-repository.js";
import { PostgresDiagnosisCodeCandidateRunRepository } from "./database/diagnosis-code-candidate-run-repository.js";
import {
  PostgresEncounterNoteRepository,
  type TransactionalSqlExecutor,
} from "./database/encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "./database/prescription-draft-repository.js";
import type { ClinicalDrugErpMappingRepository } from "./ports/clinical-drug-erp-mapping-repository.js";
import type { KnowledgeSourceCatalogRepository } from "./ports/knowledge-source-catalog-repository.js";
import type { DiagnosisCodeCatalogRepository } from "./ports/diagnosis-code-catalog-repository.js";
import type { DiagnosisCodeCandidateRunRepository } from "./ports/diagnosis-code-candidate-run-repository.js";
import type { DrugCatalogReader } from "./ports/drug-catalog-reader.js";
import type { InventoryStatusReader } from "./ports/inventory-status-reader.js";
import type { PrescriptionDraftRepository } from "./ports/prescription-draft-repository.js";

export interface ClinicalWriteRuntime {
  encounterNoteRepository: PostgresEncounterNoteRepository;
  prescriptionDraftRepository: PrescriptionDraftRepository;
  drugCatalogReader: DrugCatalogReader;
  inventoryStatusReader: InventoryStatusReader;
  clinicalDrugErpMappingRepository: ClinicalDrugErpMappingRepository;
  knowledgeSourceCatalogRepository: KnowledgeSourceCatalogRepository;
  diagnosisCodeCatalogRepository: DiagnosisCodeCatalogRepository;
  diagnosisCodeCandidateRunRepository: DiagnosisCodeCandidateRunRepository;
}

export function resolveClinicalWriteRuntime(input: {
  database?: TransactionalSqlExecutor;
}): ClinicalWriteRuntime | undefined {
  if (!input.database) return undefined;

  return {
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
    diagnosisCodeCatalogRepository: new PostgresDiagnosisCodeCatalogRepository(
      input.database,
    ),
    diagnosisCodeCandidateRunRepository:
      new PostgresDiagnosisCodeCandidateRunRepository(input.database),
  };
}
