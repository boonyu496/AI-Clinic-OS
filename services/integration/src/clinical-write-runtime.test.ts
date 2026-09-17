import { describe, expect, it, vi } from "vitest";
import { LocalDrugCatalogProvider } from "./database/local-drug-catalog-provider.js";
import { LocalInventoryStatusProvider } from "./database/local-inventory-status-provider.js";
import { PostgresClinicalDrugErpMappingRepository } from "./database/clinical-drug-erp-mapping-repository.js";
import { PostgresKnowledgeSourceCatalogRepository } from "./database/knowledge-source-catalog-repository.js";
import { PostgresDiagnosisCodeCatalogRepository } from "./database/diagnosis-code-catalog-repository.js";
import { PostgresDiagnosisCodeCandidateRunRepository } from "./database/diagnosis-code-candidate-run-repository.js";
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
    expect(runtime?.diagnosisCodeCatalogRepository).toBeInstanceOf(
      PostgresDiagnosisCodeCatalogRepository,
    );
    expect(runtime?.diagnosisCodeCandidateRunRepository).toBeInstanceOf(
      PostgresDiagnosisCodeCandidateRunRepository,
    );
    expect(runtime).not.toHaveProperty("patientConfirmationGate");
    expect(runtime).not.toHaveProperty("principalResolver");
  });
});
