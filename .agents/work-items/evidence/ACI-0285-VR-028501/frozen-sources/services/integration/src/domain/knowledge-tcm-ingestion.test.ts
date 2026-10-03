import { describe, expect, it } from "vitest";
import {
  stableTcmSourceIdentityId,
  tcmKnowledgeRowId,
  tcmKnowledgeWp22AcupointCatalog,
  tcmKnowledgeWp22ClassicCatalog,
  tcmKnowledgeWp22DiagnosisCatalog,
  tcmKnowledgeWp22FormulaCatalog,
  tcmKnowledgeWp22HerbCatalog,
} from "./knowledge-tcm-ingestion.js";

describe("TCM source identity IDs", () => {
  it("pins typed codes instead of merging by display name", () => {
    expect(stableTcmSourceIdentityId("herb", "HERB-001")).toBe(
      tcmKnowledgeWp22HerbCatalog[0]?.sourceIdentityId,
    );
    expect(stableTcmSourceIdentityId("formula", "FORM-001")).toBe(
      tcmKnowledgeWp22FormulaCatalog[0]?.sourceIdentityId,
    );
    expect(stableTcmSourceIdentityId("classic", "TEXT-001")).toBe(
      tcmKnowledgeWp22ClassicCatalog[0]?.sourceIdentityId,
    );
    expect(stableTcmSourceIdentityId("dx", "DX-001")).toBe(
      tcmKnowledgeWp22DiagnosisCatalog[0]?.sourceIdentityId,
    );
    expect(stableTcmSourceIdentityId("acupoint", "AP-001")).toBe(
      tcmKnowledgeWp22AcupointCatalog[0]?.sourceIdentityId,
    );
    expect(
      tcmKnowledgeRowId({
        tenantId: "ten_a",
        clinicId: "cli_a",
        releaseId: "aaaaaaaa-1111-4111-8111-111111111111",
        kind: "herb",
        code: "HERB-001",
      }),
    ).not.toBe(
      tcmKnowledgeRowId({
        tenantId: "ten_a",
        clinicId: "cli_b",
        releaseId: "aaaaaaaa-1111-4111-8111-111111111111",
        kind: "herb",
        code: "HERB-001",
      }),
    );
  });
});
