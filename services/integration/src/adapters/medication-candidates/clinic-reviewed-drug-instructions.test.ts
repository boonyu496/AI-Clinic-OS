import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../construction/in-memory-knowledge-reference-catalog-repository.js";
import { saveReviewedInstructionTestFixture } from "../../testing/reviewed-instruction-test-fixture.js";
import { loadClinicReviewedDrugInstructions } from "./clinic-reviewed-drug-instructions.js";

const scope = { tenantId: "unit-tenant", clinicId: "unit-clinic" };
async function fixture() {
  const repository = new InMemoryKnowledgeReferenceCatalogRepository();
  const releaseId = "03400000-0000-4340-8340-000000000001";
  await repository.saveStagedRelease({
    release: {
      ...scope,
      id: releaseId,
      datasetId: "unit-fixture-only",
      sourceKind: "INTERNAL",
      licenseKind: "FIRST_PARTY_LICENSED",
      title: "UNIT TEST ONLY",
      publisher: "UNIT TEST ONLY",
      versionLabel: "unit-v1",
      sourceUrl: null,
      sourceRevision: null,
      contentSha256: "e".repeat(64),
      rowCount: 1,
      status: "STAGED",
      reviewStatus: "DRAFT",
      importedBy: "unit-importer",
      importedAt: "2026-09-18T00:00:00.000Z",
      reviewedBy: null,
      reviewedAt: null,
      isPatientRecord: false,
    },
    audit: {
      ...scope,
      id: "unit-import",
      eventType: "KNOWLEDGE_RELEASE_IMPORTED",
      releaseId,
      actorId: "unit-importer",
      actorRole: "DOCTOR",
      correlationId: "unit-fixture",
      datasetId: "unit-fixture-only",
      contentSha256: "e".repeat(64),
      rowCount: 1,
      failureCode: null,
      recordedAt: "2026-09-18T00:00:00.000Z",
    },
  });
  await saveReviewedInstructionTestFixture(repository, {
    ...scope,
    releaseId,
    instructions: [
      {
        ...scope,
        id: "03400000-0000-4340-8340-000000000002",
        releaseId,
        drugCode: "UNIT-DRUG",
        genericName: "Unit drug",
        indications: [{ text: "Unit indication" }],
        contraindications: [],
        adultDosage: {
          doseAmount: "1",
          doseUnit: "mg",
          route: "oral",
          frequency: "once",
        },
        sourceName: "UNIT TEST ONLY",
        versionLabel: "unit-v1",
        reviewStatus: "DRAFT",
      },
    ],
  });
  return repository;
}
const load = (repository: InMemoryKnowledgeReferenceCatalogRepository) =>
  loadClinicReviewedDrugInstructions({ repository, ...scope });
describe("reviewed instruction loader follows the accepted provenance contract", () => {
  it("fixture construction cannot reset a published release to bypass import guards", async () => {
    const repository = await fixture();
    const before = JSON.stringify(repository.releases);
    await expect(
      saveReviewedInstructionTestFixture(repository, {
        ...scope,
        releaseId: repository.releases[0]!.id,
        instructions: repository.drugInstructions,
      }),
    ).rejects.toThrow("TEST_FIXTURE_REQUIRES_STAGED_DRAFT");
    expect(JSON.stringify(repository.releases)).toBe(before);
  });
  it("loads independently reviewed licensed INTERNAL instructions with matching product/source", async () => {
    const repository = await fixture();
    const result = await load(repository);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      drugCode: "UNIT-DRUG",
      reviewStatus: "APPROVED",
      importedBy: "unit-importer",
      reviewedBy: "unit-fixture-independent-reviewer",
    });
  });
  it.each([
    "missing-proof",
    "public-identity-only",
    "source-mismatch",
    "product-mismatch",
    "self-instruction-review",
    "self-release-review",
    "draft-instruction",
    "inactive-release",
  ])("rejects %s without inventing knowledge", async (reason) => {
    const repository = await fixture();
    const release = repository.releases[0]!;
    const instruction = repository.drugInstructions[0]!;
    if (reason === "missing-proof") release.sourceProvenance = null;
    if (reason === "public-identity-only") {
      release.sourceKind = "OFFICIAL";
      release.licenseKind = "OFFICIAL_PUBLIC_NOTICE";
    }
    if (reason === "source-mismatch")
      instruction.sourceFileSha256 = "0".repeat(64);
    if (reason === "product-mismatch")
      repository.drugs[0]!.manufacturer = "different";
    if (reason === "self-instruction-review")
      instruction.reviewedBy = instruction.importedBy;
    if (reason === "self-release-review")
      release.reviewedBy = release.importedBy;
    if (reason === "draft-instruction") instruction.reviewStatus = "DRAFT";
    if (reason === "inactive-release") release.status = "STAGED";
    expect(await load(repository)).toEqual([]);
  });
  it("rejects cross-tenant and cross-clinic reads", async () => {
    const repository = await fixture();
    expect(
      await loadClinicReviewedDrugInstructions({
        repository,
        ...scope,
        tenantId: "other",
      }),
    ).toEqual([]);
    expect(
      await loadClinicReviewedDrugInstructions({
        repository,
        ...scope,
        clinicId: "other",
      }),
    ).toEqual([]);
  });
  it("rejects a foreign product row even if a faulty adapter returns it", async () => {
    const repository = await fixture();
    const products = await repository.listDrugs({
      ...scope,
      releaseId: repository.releases[0]!.id,
    });
    repository.listDrugs = async () =>
      products.map((product) => ({ ...product, tenantId: "other" }));
    expect(await load(repository)).toEqual([]);
  });
});
