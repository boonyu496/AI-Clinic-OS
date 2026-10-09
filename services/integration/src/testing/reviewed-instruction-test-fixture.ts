import type { KnowledgeIngestionAuditRecord } from "../domain/knowledge-western-ingestion.js";
import type { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";

type Instructions = Parameters<
  InMemoryKnowledgeReferenceCatalogRepository["saveDrugInstructions"]
>[0];

/** Unit-fixture construction only: no real document, license, Patient or platform.
 * Import and review still use the real repository guards and audit methods.
 * A product mapping and retrieval evidence are separate test dependencies.
 */
export async function saveReviewedInstructionTestFixture(
  repository: InMemoryKnowledgeReferenceCatalogRepository,
  input: Instructions,
): Promise<void> {
  const release = repository.releases.find(
    (r) =>
      r.id === input.releaseId &&
      r.tenantId === input.tenantId &&
      r.clinicId === input.clinicId,
  );
  if (!release) throw new Error("TEST_FIXTURE_RELEASE_MISSING");
  // The preceding saveStagedRelease constructs a snapshot. Establish the legal
  // starting state before exercising import, independent review and publish.
  release.status = "STAGED";
  release.reviewStatus = "DRAFT";
  release.reviewedBy = null;
  release.reviewedAt = null;
  const synthetic = release.licenseKind === "SYNTHETIC_TEST_ONLY";
  const instructions = input.instructions.map((item) => ({
    ...item,
    importedBy: release.importedBy,
    reviewStatus: "DRAFT" as const,
  }));
  if (!synthetic) {
    // OFFICIAL_PUBLIC_NOTICE authorizes identity fields, never instruction text.
    // Exercise the permitted INTERNAL/licensed contract with explicitly fictional
    // fixture metadata, without claiming a real license pack or official source.
    release.sourceKind = "INTERNAL";
    release.licenseKind = "FIRST_PARTY_LICENSED";
    const products = instructions.map((item) => ({
      genericName: item.genericName,
      approvalNumber: "UNIT-TEST-PRODUCT",
      dosageForm: item.dosageForm ?? "胶囊",
      strength: item.strength ?? "500mg",
      manufacturer: "UNIT TEST ONLY",
    }));
    release.sourceProvenance = {
      purpose: "STRUCTURED_DRUG_INSTRUCTION",
      sourceFileSha256: "f".repeat(64),
      sourceUrl: "https://fixture.example.test/instruction",
      versionLabel: release.versionLabel,
      licenseReference: "UNIT_TEST_ONLY_NO_REAL_LICENSE_RIGHTS",
      allowedUse: "clinic-scoped-structured-fields",
      productLinks: products,
    };
    const productIds = new Set<string>();
    instructions.forEach((item, index) => {
      const product = products[index]!;
      Object.assign(item, product, {
        sourceFileSha256: release.sourceProvenance!.sourceFileSha256,
        sourceUrl: release.sourceProvenance!.sourceUrl,
        versionLabel: release.versionLabel,
      });
      productIds.add(item.id);
      repository.drugs.push({
        id: item.id,
        releaseId: release.id,
        tenantId: release.tenantId,
        clinicId: release.clinicId,
        drugType: "WESTERN",
        ...product,
        pinyin: null,
        aliases: null,
        atcCode: null,
        nedlCode: item.drugCode,
        dataSource: "NEDL_2026",
        reviewStatus: "DRAFT",
        isPatientRecord: false,
      });
    });
    // These legacy cases explicitly exercise missing retrieval. Valid canonical
    // product matching must not fabricate retrieval evidence for the proposer.
    const original = repository.listIdentityRows.bind(repository);
    repository.listIdentityRows = async (scope) =>
      (await original(scope)).filter(
        (row) =>
          !instructions.some(
            (item) =>
              row.code === item.drugCode &&
              row.displayName === item.genericName,
          ),
      );
    // Keep the mapping solely in the fixture repository; no production loader.
    if (productIds.size !== instructions.length)
      throw new Error("TEST_FIXTURE_DUPLICATE_PRODUCT");
  }
  const audit = (
    eventType: KnowledgeIngestionAuditRecord["eventType"],
    id: string,
  ): KnowledgeIngestionAuditRecord => ({
    id,
    tenantId: input.tenantId,
    clinicId: input.clinicId,
    eventType,
    releaseId: input.releaseId,
    actorId: "unit-fixture-independent-reviewer",
    actorRole: "DOCTOR",
    correlationId: "unit-fixture-review",
    datasetId: release.datasetId,
    contentSha256: release.contentSha256,
    rowCount: instructions.length,
    failureCode: null,
    recordedAt: "2026-09-19T01:00:00.000Z",
  });
  await repository.saveDrugInstructions({
    ...input,
    instructions,
    audit: audit("KNOWLEDGE_RELEASE_IMPORTED", "fixture-import-" + release.id),
  });
  for (const item of instructions)
    await repository.reviewDrugInstruction({
      ...input,
      instructionId: item.id,
      reviewStatus: "APPROVED",
      audit: audit("KNOWLEDGE_RELEASE_REVIEWED", "fixture-review-" + item.id),
    });
  const staged = await repository.getRelease(input);
  if (!staged) throw new Error("TEST_FIXTURE_RELEASE_MISSING");
  const reviewed = {
    ...staged,
    reviewStatus: "APPROVED" as const,
    reviewedBy: "unit-fixture-independent-reviewer",
    reviewedAt: "2026-09-19T01:00:00.000Z",
  };
  await repository.saveReviewedRelease({
    release: reviewed,
    audit: audit(
      "KNOWLEDGE_RELEASE_APPROVED",
      "fixture-release-review-" + release.id,
    ),
  });
  await repository.savePublishedRelease({
    release: { ...reviewed, status: "ACTIVE" },
    audit: audit(
      "KNOWLEDGE_RELEASE_ACTIVATED",
      "fixture-publish-" + release.id,
    ),
  });
}
