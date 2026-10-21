import { describe, expect, it, vi } from "vitest";
import { LocalDrugCatalogProvider } from "./database/local-drug-catalog-provider.js";
import { LocalInventoryStatusProvider } from "./database/local-inventory-status-provider.js";
import { PostgresClinicalDrugErpMappingRepository } from "./database/clinical-drug-erp-mapping-repository.js";
import { PostgresKnowledgeSourceCatalogRepository } from "./database/knowledge-source-catalog-repository.js";
import { PostgresPlatformKnowledgeSourceCatalogRepository } from "./database/platform-knowledge-source-catalog-repository.js";
import { PostgresClinicPlatformSourceAdoptionStore } from "./database/clinic-platform-source-adoption-store.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./database/knowledge-reference-catalog-repository.js";
import { PostgresKnowledgeRetrievalChunkRepository } from "./database/knowledge-retrieval-chunk-repository.js";
import { PostgresEncounterNoteRepository } from "./database/encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "./database/prescription-draft-repository.js";
import { resolveClinicalWriteRuntime } from "./clinical-write-runtime.js";

function fakeDatabase() {
  return {
    query: vi.fn(),
    transaction: vi.fn(),
  };
}

describe("resolveClinicalWriteRuntime", () => {
  it("stays unconfigured without a database", () => {
    expect(resolveClinicalWriteRuntime({})).toBeUndefined();
  });

  it("wires durable note, prescription, catalog and inventory-status stores", () => {
    const runtime = resolveClinicalWriteRuntime({
      database: fakeDatabase(),
    });

    expect(runtime?.encounterNoteRepository).toBeInstanceOf(
      PostgresEncounterNoteRepository,
    );
    expect(runtime?.prescriptionDraftRepository).toBeInstanceOf(
      PostgresPrescriptionDraftRepository,
    );
    expect(runtime?.drugCatalogReader).toBeInstanceOf(LocalDrugCatalogProvider);
    expect(runtime?.inventoryStatusReader).toBeInstanceOf(
      LocalInventoryStatusProvider,
    );
    expect(runtime?.clinicalDrugErpMappingRepository).toBeInstanceOf(
      PostgresClinicalDrugErpMappingRepository,
    );
    expect(runtime?.knowledgeSourceCatalogRepository).toBeInstanceOf(
      PostgresKnowledgeSourceCatalogRepository,
    );
    expect(runtime?.platformKnowledgeSourceCatalogRepository).toBeInstanceOf(
      PostgresPlatformKnowledgeSourceCatalogRepository,
    );
    expect(runtime?.clinicPlatformSourceAdoptionStore).toBeInstanceOf(
      PostgresClinicPlatformSourceAdoptionStore,
    );
    expect(runtime?.knowledgeReferenceCatalogRepository).toBeInstanceOf(
      PostgresKnowledgeReferenceCatalogRepository,
    );
    expect(runtime?.knowledgeRetrievalChunkRepository).toBeInstanceOf(
      PostgresKnowledgeRetrievalChunkRepository,
    );
    expect(runtime).not.toHaveProperty("patientConfirmationGate");
    expect(runtime).not.toHaveProperty("principalResolver");
  });
});
